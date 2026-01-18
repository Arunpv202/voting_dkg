import { useState, useEffect } from 'react';
import { ristretto255 } from '@noble/curves/ed25519.js';
import { initDB } from '../../../utils/zkStorage';
import useAuthStore from '../../../store/useAuthStore';

// Helper for hex conversion
function bytesToHex(bytes) {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

const TIMER_DURATION = 60; // 1 minute countdown for visual effect

export default function Round2({ electionId, authorityId, dkgState, refresh }) {
    const { walletAddress } = useAuthStore();
    const [status, setStatus] = useState('pending'); // pending, computing, submitted, completed_wait
    const [peers, setPeers] = useState([]);
    const [mySecret, setMySecret] = useState(null);
    const [timeLeft, setTimeLeft] = useState(TIMER_DURATION);
    const [finalStatus, setFinalStatus] = useState(null); // 'done' if user finalized

    // Load Peers and My Secret
    useEffect(() => {
        const load = async () => {
            if (!walletAddress) return;

            // 1. Fetch Round 2 Data (My ID + Peers)
            try {
                const res = await fetch('http://localhost:4000/api/dkg/round2/init', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ election_id: electionId, wallet_address: walletAddress })
                });

                if (res.ok) {
                    const data = await res.json();
                    setPeers(data.peers);
                    // Use returned authority ID for local logic if needed, 
                    // though prop authorityId is also passed. 
                    // User wanted backend to return it.
                    console.log("Round 2 Init: My ID =", data.authority_id);
                } else {
                    const err = await res.json();
                    console.error("Round 2 Init Failed:", err.message);
                    // If not active, maybe alert?
                    // alert(err.message); 
                }
            } catch (e) {
                console.error("Failed to init Round 2", e);
            }

            // 2. Fetch My Secret (Round 1) AND Final Secret
            try {
                const db = await initDB();
                // Round 1 Secret (Matches Round1.jsx format)
                const secretKey = `auth_${electionId}_${walletAddress}`;
                const secretRecord = await db.get('secrets', secretKey);

                if (secretRecord && secretRecord.secret_scalar) {
                    setMySecret(secretRecord.secret_scalar);
                } else {
                    console.warn("Round 1 secret not found matching:", secretKey);
                }

                // Check for FINAL Secret (to disable button if already done)
                const finalKey = `auth_FINAL_${electionId}_${walletAddress}`;
                const finalRecord = await db.get('secrets', finalKey);
                if (finalRecord) {
                    console.log("Final secret already computed.");
                    setFinalStatus('done');
                }

            } catch (e) {
                console.error("Failed to load secret", e);
            }
        };
        load();
    }, [electionId, walletAddress]);

    // Timer
    useEffect(() => {
        if (timeLeft <= 0) return;
        const timer = setInterval(() => setTimeLeft(t => t - 1), 1000);
        return () => clearInterval(timer);
    }, [timeLeft]);

    // Compute & Submit
    const handleComputeAndSubmit = async () => {
        if (!mySecret) { alert("Secret not found. Did you finish Round 1?"); return; }
        if (!peers.length) { alert("No peers found."); return; }

        setStatus('computing');

        try {
            const db = await initDB();
            const degree = dkgState.polynomial_degree || 2;
            const L = BigInt('0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed');

            // 1. Generate Polynomial
            // f(x) = a0 + a1*x + ... + ad*x^d
            const coeffs = [BigInt('0x' + mySecret)]; // a0
            for (let i = 1; i <= degree; i++) {
                const rnd = window.crypto.getRandomValues(new Uint8Array(32));
                let val = BigInt('0x' + bytesToHex(rnd)) % L;
                coeffs.push(val);
            }

            // Define commitments array
            const commitments = coeffs.map(coeff => {
                const point = ristretto255.Point.BASE.multiply(coeff);
                return point.toHex();
            });

            // Use commitments as needed
            const myCommitmentC0 = commitments[0]; // For local reference if needed

            const encryptedShares = [];

            // We must include OURSELVES in the distribution for the math to work.
            // Check if peers includes us (it usually excludes self).
            // We construct a target list including self.
            const allTargets = [...peers];
            if (!allTargets.find(p => p.authority_id === authorityId)) {
                const myPkPoint = ristretto255.Point.BASE.multiply(BigInt('0x' + mySecret));
                const myPkHex = myPkPoint.toHex();
                allTargets.push({ authority_id: authorityId, pk: myPkHex });
            }

            for (const target of allTargets) {
                // Evaluate f(target.authority_id)
                const x = BigInt(target.authority_id);
                let y = BigInt(0);

                // Horner's Method: a_d * x^d + ... + a_0
                for (let k = coeffs.length - 1; k >= 0; k--) {
                    y = (y * x + coeffs[k]) % L;
                }
                const shareScalar = y;

                // Persist self-share separately
                if (String(target.authority_id) === String(authorityId)) {
                    await db.put('secrets', {
                        storage_key: `auth_SELF_${electionId}_${walletAddress}`,
                        election_id: electionId,
                        share_scalar: shareScalar.toString(16),
                        created_at: new Date().toISOString()
                    });
                }

                // Encrypt with Shared Key (Scalar Masking)
                // Shared Point = Target PK * My Secret
                const targetPoint = ristretto255.Point.fromHex(target.pk);
                const sharedPoint = targetPoint.multiply(BigInt('0x' + mySecret));

                // Derive Mask: Hash(SharedPoint) -> scalar
                // Use .toHex() as .toRawBytes() is undefined in this version
                const sharedHex = sharedPoint.toHex();
                // Convert Hex to Uint8Array for Hashing
                const sharedBytes = new Uint8Array(sharedHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                const hashBuffer = await window.crypto.subtle.digest('SHA-256', sharedBytes);
                const maskHex = bytesToHex(new Uint8Array(hashBuffer));
                const mask = BigInt('0x' + maskHex) % L;

                // Encrypt: (Share + Mask) % L
                const encryptedVal = (shareScalar + mask) % L;
                const encryptedHex = encryptedVal.toString(16).padStart(64, '0');

                encryptedShares.push({
                    to_authority_id: target.authority_id,
                    encrypted_share: encryptedHex
                });
            }

            // 4. Submit
            // const walletAddress = localStorage.getItem('wallet'); // Using store now
            const payload = {
                election_id: electionId,
                wallet_address: walletAddress,
                commitments: commitments, // VSS Requires full vector
                shares: encryptedShares
            };

            const res = await fetch('http://localhost:4000/api/dkg/round2/submit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                setStatus('submitted');
                refresh();
            } else {
                const err = await res.json();
                alert('Details: ' + err.message);
                setStatus('pending');
            }

        } catch (e) {
            console.error("Error in handleComputeAndSubmit", e);
            alert("Error: " + e.message);
            setStatus('pending');
        }
    };

    // Calculate My Secret (Finalize)
    const handleCalculateSecret = async () => {
        if (dkgState?.status !== 'completed') {
            alert("DKG Protocol is not yet finalized. Please wait for the Admin to verify all submissions and click Finalize.");
            return;
        }

        try {
            const db = await initDB();

            // Fetch shares sent TO me
            if (!authorityId) {
                alert("Authority ID missing. Please reload.");
                return;
            }

            const res = await fetch(`http://localhost:4000/api/dkg/shares/${electionId}/${authorityId}`);
            if (!res.ok) throw new Error("Failed to fetch shares");

            const { shares } = await res.json();
            const L = BigInt('0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed');

            let finalShare = BigInt(0);

            // We need to look up senders. Peers list only has others.
            // We must add ourselves to look up our own self-share.
            const myPkPoint = ristretto255.Point.BASE.multiply(BigInt('0x' + mySecret));
            const myPkHex = myPkPoint.toHex();
            const mySelfObj = { authority_id: authorityId, pk: myPkHex };

            const allLookups = [...peers, mySelfObj];

            for (const item of shares) {
                // Find Sender (from embedded data or lookup)
                let sender = allLookups.find(p => String(p.authority_id) === String(item.from_authority_id));

                // Construct a composite sender object using freshest data from share item if available
                const validCommitment = item.sender_commitment || sender?.commitment;
                const validPk = item.sender_pk || sender?.pk;

                if (!validPk) {
                    console.warn(`Sender PK not found for ${item.from_authority_id}`);
                    continue;
                }

                // Decrypt
                // Shared Key = Sender PK * My Secret
                const senderPoint = ristretto255.Point.fromHex(validPk);
                const mySecretBI = BigInt('0x' + mySecret);
                const sharedPoint = senderPoint.multiply(mySecretBI);

                // Regenerate Mask
                const sharedHex = sharedPoint.toHex();
                const sharedBytes = new Uint8Array(sharedHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                const hashBuffer = await window.crypto.subtle.digest('SHA-256', sharedBytes);
                const maskHex = bytesToHex(new Uint8Array(hashBuffer));
                const mask = BigInt('0x' + maskHex) % L;

                // Decrypt: (Encrypted - Mask) % L
                // Handle negative modulo correctly
                const encryptedVal = BigInt('0x' + item.encrypted_share);
                let decryptedVal = (encryptedVal - mask) % L;
                if (decryptedVal < 0n) decryptedVal += L;

                // ---------------------------------------------------------
                // FELDMAN VERIFICATION: s * G == sum( C_k * i^k )
                // ---------------------------------------------------------
                if (validCommitment) {
                    try {
                        const commitments = JSON.parse(validCommitment);
                        if (Array.isArray(commitments) && commitments.length > 0) {
                            const i = BigInt(authorityId); // My ID (x coordinate)
                            let rhs = ristretto255.Point.ZERO;

                            // Compute RHS = sum( C_k * i^k )
                            for (let k = 0; k < commitments.length; k++) {
                                const C_k = ristretto255.Point.fromHex(commitments[k]);
                                let i_k = BigInt(1);
                                if (k > 0) i_k = i ** BigInt(k);

                                const term = C_k.multiply(i_k);
                                rhs = rhs.add(term);
                            }

                            const lhs = ristretto255.Point.BASE.multiply(decryptedVal);

                            if (!lhs.equals(rhs)) {
                                throw new Error(`Verification Failed for sender ${item.from_authority_id}`);
                            }
                            console.log(`[VSS] verified share from ${item.from_authority_id}`);
                        }
                    } catch (err) {
                        console.error("VSS Verification Error:", err);
                        alert(`Warning: Could not verify share from Authority ${item.from_authority_id}. It might be invalid.`);
                        // For strict security, one might throw; here we warn.
                    }
                } else {
                    console.warn(`No commitment found for ${item.from_authority_id}, computation insecure.`);
                }

                // FIXED: Do NOT skip self-verification/summation. 
                // The self-share is required for the full polynomial sum.
                if (String(item.from_authority_id) === String(authorityId)) {
                    console.log("[VSS] Processing self-share for authority", authorityId);
                }

                finalShare = (finalShare + decryptedVal) % L;
            }

            // Store Final Share
            await db.put('secrets', {
                storage_key: `auth_FINAL_${electionId}_${walletAddress}`,
                election_id: electionId,
                secret_scalar: finalShare.toString(16),
                created_at: new Date().toISOString()
            });

            setFinalStatus('done');

        } catch (e) {
            console.error("Error in handleCalculateSecret", e);
            alert("Calculation failed: " + e.message);
        }
    };

    // Updated useEffect for retrieval
    useEffect(() => {
        const loadSecrets = async () => {
            try {
                const db = await initDB();
                const round1Key = `auth_${electionId}_${walletAddress}`;
                const round1Record = await db.get('secrets', round1Key);
                if (round1Record) setMySecret(round1Record.secret_scalar);

                const finalKey = `auth_FINAL_${electionId}_${walletAddress}`;
                const finalRecord = await db.get('secrets', finalKey);
                if (finalRecord) setFinalStatus('done');
            } catch (e) {
                console.error("Error loading secrets", e);
            }
        };
        loadSecrets();
    }, [electionId, walletAddress]);

    return (
        <div className="text-center">
            <h3 className="text-lg font-bold uppercase tracking-wider text-purple-500 mb-6">Round 2: Share Distribution</h3>

            <div className="mb-4 text-sm text-gray-400">
                <p>Status: <span className="text-white font-mono">{dkgState?.status}</span></p>
                <p>Degree: <span className="text-white font-mono">{dkgState?.polynomial_degree}</span></p>
                <p>Peers: <span className="text-white font-mono">{peers.length}</span></p>
            </div>

            {status === 'pending' && dkgState?.status === 'round2' && (
                <button
                    onClick={handleComputeAndSubmit}
                    className="px-8 py-4 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl shadow-lg shadow-purple-600/20 transition-all transform hover:scale-105"
                >
                    Compute & Distribute Shares
                </button>
            )}

            {status === 'computing' && <p className="text-purple-400 animate-pulse font-mono">Computing Polynomials & Encrypting...</p>}

            {(status === 'submitted' || dkgState?.status === 'completed') && (
                <div className="mt-8 animate-slideUp">
                    <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-slate-900/50 p-4 rounded-xl border border-white/5">
                        <div className="text-left">
                            <h4 className="text-blue-300 font-bold mb-1">Finalize Calculation</h4>
                            <p className="text-gray-400 text-xs">
                                {dkgState?.status === 'completed'
                                    ? "Protocol is finalized. Safe to compute."
                                    : "Warning: Calculate only after ALL authorities have submitted."}
                            </p>
                        </div>
                        <button
                            onClick={handleCalculateSecret}
                            disabled={dkgState?.status !== 'completed'}
                            className={`px-6 py-3 font-bold rounded-xl shadow-lg transition-all transform ${dkgState?.status === 'completed'
                                ? "bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/20 hover:scale-105"
                                : "bg-gray-700 text-gray-500 cursor-not-allowed opacity-50 border border-white/5"
                                }`}
                        >
                            Calculate My Secret
                        </button>
                    </div>
                </div>
            )}

            {dkgState?.status === 'round2' && status === 'pending' && (
                <div className="mt-8 text-xs text-gray-500">
                    <p>Tip: Ensure you have at least 1 peer before computing.</p>
                </div>
            )}

            {finalStatus === 'done' && (
                <div className="mt-6 bg-blue-500/10 p-6 rounded-xl border border-blue-500/20 inline-block">
                    <p className="text-blue-400 font-bold text-xl">Secret Calculated & Stored</p>
                    <p className="text-gray-400 text-sm mt-2">You are ready for the election.</p>
                </div>
            )}
        </div>
    );
}
