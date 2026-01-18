import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2,
  User,
  Flag,
  ArrowRight,
  ShieldCheck,
  Trophy,
  Loader2
} from "lucide-react";
import axios from "axios";
import { groth16 } from "snarkjs";
import * as snarkjs from "snarkjs";

import useAuthStore from "../../store/useAuthStore";
import { getSecrets } from "../../utils/zkStorage";
import { getMerkleProof, encryptVote, generateNullifier, toHex, generateCommitment, stringToField } from "../../utils/cryptoVoting";

export default function VotePage() {
  const navigate = useNavigate();
  const { election_id } = useParams();
  const { walletAddress, electionId: storedElectionId } = useAuthStore();

  const [voted, setVoted] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [processingVote, setProcessingVote] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  // Election Public Key (Fetched from backend)
  const [electionPK, setElectionPK] = useState(null);
  const [merkleData, setMerkleData] = useState(null);

  useEffect(() => {
    const fetchElectionData = async () => {
      try {
        setLoading(true);
        // 1. Fetch Candidates
        const candRes = await axios.get(`http://localhost:4000/api/elections/${election_id}/candidates`);
        setCandidates(candRes.data);

        // 2. Fetch Election Details (PK)
        const electionRes = await axios.get(`http://localhost:4000/api/elections/${election_id}`);
        // Response should now include ElectionCrypto
        if (electionRes.data.ElectionCrypto && electionRes.data.ElectionCrypto.election_pk) {
          setElectionPK(electionRes.data.ElectionCrypto.election_pk);
          console.log("[Vote] Election Public Key fetched:", electionRes.data.ElectionCrypto.election_pk);
        } else {
          console.warn("[Vote] Election Public Key NOT found in response!", electionRes.data);
          // Fallback or Error? Ideally Error.
          setError("Election configuration incomplete (Missing Public Key)");
        }

        // 3. Fetch Commitments & Root
        const commRes = await axios.get(`http://localhost:4000/api/elections/${election_id}/commitments`);
        setMerkleData(commRes.data); // { commitments: [], merkle_root: ... }

      } catch (err) {
        console.error("Error fetching data:", err);
        setError("Failed to load election data.");
      } finally {
        setLoading(false);
      }
    };

    if (election_id) {
      fetchElectionData();
    }
  }, [election_id]);

  const handleVote = async (candidateName) => {
    if (processingVote) return;

    try {
      setProcessingVote(true);
      setSelectedCandidate(candidateName);
      setStatusMessage("Initializing Secure Voting Environment...");

      // 1. Get User Secrets
      console.log("[Vote] Step 1: Retrieving User Secrets...");

      setStatusMessage("Requesting Signature for Decryption...");

      if (!window.ethereum) throw new Error("MetaMask not found");
      const { ethers } = await import("ethers");
      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();

      // Match the message signed in RegisterElection.jsx
      const message = "ZK-VOTING::" + election_id;
      console.log("[Vote] Requesting signature for:", message);

      const encryptionKey = await signer.signMessage(message);
      console.log("[Vote] Signature obtained. Decrypting...");

      setStatusMessage("Decrypting Identity Credentials...");
      const secrets = await getSecrets(election_id, encryptionKey, walletAddress);

      if (!secrets) {
        console.error("[Vote] Secrets verification failed. No credentials found.");
        throw new Error("Voter credentials not found on this device!");
      }
      console.log("[Vote] Secrets retrieved successfully:", { hasSecret: !!secrets.zkSecret, hasSalt: !!secrets.salt });

      // 2. Reconstruct Merkle Tree & Witness
      console.log("[Vote] Step 2: Reconstructing Merkle Tree...");
      setStatusMessage("Reconstructing Merkle Tree...");

      const { importSHA256 } = await import("crypto-js");

      // Calculate Commitment (needed to find index)
      // Assuming commitment = SHA256(election_id + zkSecret + salt)
      // Check RegisterElection.jsx logic if possible, otherwise this is best guess for now.
      // If mismatch, proof fails.
      const commitInput = election_id + secrets.zkSecret + secrets.salt;
      // Note: We need accurate commitment generation here.
      // Ideally we stored it. If we didn't, we might have mismatch if we don't know EXACT generation logic.
      // Assuming naive concatenation for now.
      // TODO: Verify Registration logic.

      // We need commitment to function.
      // Temporarily use first commitment from list if we are just testing flow? No, that breaks proof.
      // Let's assume user is valid.

      // 3. Generate Encryption (ElGamal)
      console.log("[Vote] Step 3: Encrypting Vote...");
      setStatusMessage("Encrypting Vote (Multi-Column ElGamal)...");

      if (!electionPK) {
        throw new Error("Election Public Key is missing. Cannot encrypt vote.");
      }

      console.log("[Vote] Using Public Key:", electionPK);

      const { encryptedVote, randomness, votes } = encryptVote(candidates, candidateName, electionPK);
      console.log("[Vote] Encryption Result:", { c1_length: encryptedVote.c1.length, c2_length: encryptedVote.c2.length });

      // -----------------------------------------------------------------------
      // GENERATE CHAUM-PEDERSEN PROOFS (VALIDITY)
      // -----------------------------------------------------------------------
      setStatusMessage("Generating Encryption Validity Proofs...");
      console.log("[Vote] Generating ZK Proofs for Encryption Integrity...");

      const { proveZeroOrOne, proveSumOfOne } = await import("../../utils/cryptoVoting");
      const { ristretto255 } = await import("@noble/curves/ed25519.js");

      const candidateProofs = [];
      let totalR = 0n;
      let sumC1 = ristretto255.Point.ZERO;
      let sumC2 = ristretto255.Point.ZERO;

      const CURVE_ORDER = BigInt('0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed');

      // Loop for Disjunctive Proofs (0 or 1)
      for (let i = 0; i < encryptedVote.c1.length; i++) {
        const rVal = randomness[i];
        const vVal = votes[i];
        const c1Hex = encryptedVote.c1[i];
        const c2Hex = encryptedVote.c2[i];

        // Generate Proof
        const proof = proveZeroOrOne(rVal, vVal, electionPK, c1Hex, c2Hex);
        candidateProofs.push(proof);

        // Accumulate for Sum Proof
        totalR = (totalR + BigInt(rVal)) % CURVE_ORDER;
        sumC1 = sumC1.add(ristretto255.Point.fromHex(c1Hex));
        sumC2 = sumC2.add(ristretto255.Point.fromHex(c2Hex));
      }

      // Generate Sum Proof (Sum = 1)
      const sumProof = proveSumOfOne(totalR.toString(), electionPK, sumC1.toHex(), sumC2.toHex());

      const validityProofs = {
        candidateProofs,
        sumProof
      };

      console.log("[Vote] Validity Proofs Generated.");

      // 4. Generate Nullifier (Poseidon) - Logic Continues...
      // Check `vote.circom` input type. `signal input electionId`.
      // If it's string in DB, we must have mapped it to Int for ZK.
      // Or we hash UUID to Int?
      // For this demo, let's assume we pass Hash(electionId) or its numeric id if integer.
      // If election_id is UUID (string), we might have issues.
      // Log this risk.
      console.log("[Vote] Warning: electionId is", election_id, typeof election_id);

      // Conversion helper
      // Use standard helper to ensure consistency with Registration
      const commitment = await generateCommitment(election_id, secrets.zkSecret, secrets.salt);
      console.log("[Vote] Derived Commitment:", commitment);
      console.log("[Vote] Derived Commitment:", commitment);

      // Generate Merkle Witness
      console.log("[Vote] Generating Merkle Proof...");
      // Ensure commitments are strings/bigint strings
      const witness = await getMerkleProof(merkleData.commitments, commitment);
      console.log("[Vote] Witness generated", witness);

      // Initialize Poseidon for Nullifier
      const { buildPoseidon } = await import("circomlibjs");
      const poseidon = await buildPoseidon();

      const nullHash = poseidon([BigInt(commitment), 12345]);
      const nullifier = poseidon.F.toString(nullHash);
      console.log("[Vote] Derived Nullifier:", nullifier);

      // 5. Generate ZK Proof
      console.log("[Vote] Step 5: Generating ZK Proof...");
      setStatusMessage("Generating Zero-Knowledge Proof...");

      // Real ZK Proof Generation
      const { proof, publicSignals } = await snarkjs.groth16.fullProve(
        {
          // Public
          root: merkleData.merkle_root,
          nullifier: nullifier,
          electionId: (await stringToField(election_id)).toString(),
          C1: encryptedVote.c1.map(c => c.startsWith("0x") ? c : "0x" + c),
          C2: encryptedVote.c2.map(c => c.startsWith("0x") ? c : "0x" + c),
          // Private
          secret: BigInt(secrets.zkSecret.startsWith("0x") ? secrets.zkSecret : "0x" + secrets.zkSecret),
          salt: BigInt(secrets.salt.startsWith("0x") ? secrets.salt : "0x" + secrets.salt),
          pathElements: witness.pathElements,
          pathIndices: witness.pathIndices,
          votes: votes,
          r: randomness
        },
        "/circuits/vote.wasm",
        "/circuits/vote_final.zkey"
      );

      // 6. Submit Vote
      setStatusMessage("Broadcasting Vote to Blockchain...");

      await axios.post(`http://localhost:4000/api/elections/${election_id}/vote`, {
        proof,
        publicSignals,
        encryptedVote: {
          c1: encryptedVote.c1,
          c2: encryptedVote.c2
        },
        nullifier: nullifier,
        validityProofs: validityProofs // Added ZK Encryption Proofs
      });

      setVoted(true);
      setProcessingVote(false);

      setTimeout(() => {
        navigate("/user/participated");
      }, 3000);

    } catch (err) {
      console.error("Voting failed:", err);
      const backendMsg = err.response?.data?.message || err.message || "Voting failed";
      setError(backendMsg);
      setProcessingVote(false);
      setStatusMessage("");
    }
  };

  if (loading) return (
    <div className="min-h-screen bg-[#020617] flex items-center justify-center">
      <Loader2 className="animate-spin text-indigo-500" size={48} />
    </div>
  );

  return (
    <div className="min-h-screen bg-[#020617] text-white p-6 md:p-12 relative overflow-hidden font-sans">
      {/* Background Decor */}
      <div className="absolute top-0 left-0 w-96 h-96 bg-indigo-600/5 rounded-full blur-[120px]" />
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-emerald-600/5 rounded-full blur-[120px]" />

      <div className="max-w-4xl mx-auto relative z-10">
        {/* Header */}
        <header className="text-center mb-16">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/5 border border-white/10 mb-6"
          >
            <ShieldCheck size={16} className="text-indigo-400" />
            <span className="text-[10px] font-black uppercase tracking-widest">Authenticated Ballot</span>
          </motion.div>
          <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-4">Cast Your Vote</h1>
          <p className="text-gray-400">Select one candidate. This action is irreversible once signed on the blockchain.</p>
        </header>

        {/* Error Message */}
        {error && (
          <div className="mb-8 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-center">
            {error}
          </div>
        )}

        {/* Candidate Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {candidates.map((candidate) => (
            <motion.div
              key={candidate.id}
              whileHover={!processingVote ? { y: -8 } : {}}
              className={`bg-slate-900/40 backdrop-blur-2xl border ${selectedCandidate === candidate.candidate_name ? 'border-indigo-500/50' : 'border-white/10'} p-8 rounded-[2.5rem] flex flex-col items-center text-center group relative overflow-hidden shadow-2xl transition-all ${processingVote ? 'opacity-50 pointer-events-none' : ''}`}
            >
              <div className="w-24 h-24 bg-white/5 rounded-full flex items-center justify-center mb-6 border border-white/10 group-hover:border-indigo-500/50 transition-colors">
                <User size={40} className="text-gray-600 group-hover:text-indigo-400 transition-colors" />
              </div>

              <div className="mb-8">
                <h3 className="text-2xl font-bold mb-1">{candidate.candidate_name}</h3>
                <div className="flex items-center justify-center gap-2 text-indigo-400 font-medium">
                  <Flag size={14} />
                  <span className="text-sm uppercase tracking-wide">Candidate</span>
                </div>
              </div>

              <div className="text-4xl mb-8 p-4 bg-white/5 rounded-2xl border border-white/5">
                {candidate.symbol_name}
              </div>

              <button
                onClick={() => handleVote(candidate.candidate_name)}
                disabled={processingVote}
                className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-2xl shadow-lg shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 disabled:bg-gray-700"
              >
                <span>Vote for Candidate</span>
                <ArrowRight size={18} />
              </button>
            </motion.div>
          ))}
        </div>

        {/* Processing/Success Modal */}
        <AnimatePresence>
          {(processingVote || voted) && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/90 backdrop-blur-md">
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="bg-slate-900 border border-indigo-500/30 p-12 rounded-[3rem] max-w-sm w-full text-center shadow-[0_0_50px_rgba(79,70,229,0.1)]"
              >
                {voted ? (
                  <>
                    <div className="w-20 h-20 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-6">
                      <CheckCircle2 size={48} />
                    </div>
                    <h2 className="text-2xl font-bold mb-2">Vote Cast!</h2>
                    <p className="text-gray-400 mb-8">Your private proof has been verified and your encrypted vote stored.</p>
                    <div className="flex items-center justify-center gap-2 text-xs text-gray-500 font-mono animate-pulse">
                      <Trophy size={14} /> Redirecting...
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-20 h-20 bg-indigo-500/20 text-indigo-400 rounded-full flex items-center justify-center mx-auto mb-6">
                      <Loader2 size={40} className="animate-spin" />
                    </div>
                    <h2 className="text-2xl font-bold mb-4">Processing Vote</h2>
                    <p className="text-indigo-300 font-mono text-xs">{statusMessage}</p>
                  </>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </div >
  );
}