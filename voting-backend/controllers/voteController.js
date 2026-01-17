const db = require('../models');
const EncryptedVote = db.EncryptedVote;
const Election = db.Election;
const ElectionCrypto = db.ElectionCrypto;
const snarkjs = require('snarkjs');
const path = require('path');
const fs = require('fs');

exports.castVote = async (req, res) => {
    try {
        const { election_id } = req.params;
        const { proof, publicSignals, encryptedVote, nullifier } = req.body;

        // 1. Basic Validation
        console.log(`[Vote] Received vote request for election: ${election_id}`);
        // console.log("[Vote] Payload:", JSON.stringify(req.body, (key, value) => (key === 'proof' ? '...proof...' : value))); // Avoid big logs

        if (!election_id || !proof || !publicSignals || !encryptedVote || !nullifier) {
            console.error("[Vote] Missing required fields:", {
                hasElectionId: !!election_id,
                hasProof: !!proof,
                hasSignals: !!publicSignals,
                hasEncryptedVote: !!encryptedVote,
                hasNullifier: !!nullifier
            });
            return res.status(400).json({ success: false, message: "Missing required vote data" });
        }

        // 2. Check Election Status
        const election = await Election.findByPk(election_id);
        if (!election) {
            console.error(`[Vote] Election not found: ${election_id}`);
            return res.status(404).json({ success: false, message: "Election not found" });
        }
        console.log(`[Vote] Validated election existence: ${election.title}`);

        // TODO: ideally check election.status === 'ongoing', assuming status logic is handled elsewhere or relaxed for now.

        // 3. Double Voting Check (Nullifier)
        console.log(`[Vote] Checking nullifier: ${nullifier}`);
        const existingVote = await EncryptedVote.findOne({
            where: {
                election_id,
                nullifier
            }
        });

        if (existingVote) {
            console.warn(`[Vote] Double voting attempt detected for nullifier: ${nullifier}`);
            return res.status(400).json({ success: false, message: "Double voting detected. Vote rejected." });
        }

        // 4. Verify ZK Proof
        // Load Verification Key
        // Assumption: verification_key.json is stored in backend/config/zk/verification_key.json
        const vKeyPath = path.join(__dirname, '..', 'config', 'zk', 'verification_key.json');

        console.log(`[Vote] Loading Verification Key from: ${vKeyPath}`);

        if (!fs.existsSync(vKeyPath)) {
            console.error("Verification key not found at:", vKeyPath);
            return res.status(500).json({ success: false, message: "Server configuration error: Verification key missing" });
        }

        const vKey = JSON.parse(fs.readFileSync(vKeyPath, 'utf8'));

        // Verify
        console.log("[Vote] Verifying ZK Proof...");
        // Log public signals for debugging mismatch
        console.log("[Vote] Public Signals (Received):", publicSignals);

        let verified = false;
        try {
            verified = await snarkjs.groth16.verify(vKey, publicSignals, proof);
        } catch (vErr) {
            console.error("[Vote] Verification Process Check Failed:", vErr);
            return res.status(400).json({ success: false, message: "Proof verification execution failed" });
        }

        console.log(`[Vote] Proof Verification Result: ${verified}`);

        if (!verified) {
            console.warn(`[Vote] Invalid ZK Proof for election: ${election_id}`);
            return res.status(400).json({ success: false, message: "Invalid Zero-Knowledge Proof" });
        }

        // 5. Store Encrypted Vote
        // encryptedVote = { c1: [...], c2: [...] }
        await EncryptedVote.create({
            election_id,
            nullifier,
            c1: encryptedVote.c1, // stored as JSON array of strings
            c2: encryptedVote.c2
        });

        console.log(`[Vote] Vote cast successfully for election: ${election_id}`);
        res.json({ success: true, message: "Vote cast successfully" });

    } catch (error) {
        console.error("Error casting vote:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
};
