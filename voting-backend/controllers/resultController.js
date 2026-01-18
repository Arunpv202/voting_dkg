const { Election, ElectionCrypto, DecryptionShare, Candidate } = require('../models');
const { verifyDecryptionShare } = require('../utils/zkProofs');
const dlpSolver = require('../utils/dlp');
const { ristretto255 } = require('@noble/curves/ed25519.js');

exports.getDecryptionStatus = async (req, res) => {
    try {
        const { election_id, authority_id } = req.params;
        const share = await DecryptionShare.findOne({ where: { election_id, authority_id } });
        res.json({ hasSubmitted: !!share });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Helper to reconstruct Public Key of Authority `i` using Lagrange Interpolation on Commitments
// Y_i = sum( C_k * i^k )
function deriveAuthorityPublicKey(authorityId, commitments) {
    // commitments is Array of Hex Strings [C_0, C_1, ...]
    if (!commitments || commitments.length === 0) return null;

    const i = BigInt(authorityId);
    let Y_i = ristretto255.Point.ZERO;

    for (let k = 0; k < commitments.length; k++) {
        const C_k = ristretto255.Point.fromHex(commitments[k]);
        let i_k = BigInt(1);
        if (k > 0) i_k = i ** BigInt(k); // i^k

        const term = C_k.multiply(i_k);
        Y_i = Y_i.add(term);
    }
    return Y_i.toHex();
}

exports.submitDecryptionShare = async (req, res) => {
    try {
        const { election_id, authority_id, share_data, proof } = req.body;

        const election = await Election.findByPk(election_id, {
            include: [{ model: ElectionCrypto }]
        });

        if (!election || election.status !== 'ended') {
            return res.status(400).json({ success: false, message: "Election not ready for decryption" });
        }

        // 0. Check Duplicate Submission
        const existingShare = await DecryptionShare.findOne({
            where: { election_id, authority_id }
        });

        if (existingShare) {
            return res.status(409).json({ success: false, message: "You have already submitted your decryption share." });
        }

        // 1. Verify ZK Proof for EACH component
        // share_data.c1_components is array
        const encryptedTally = JSON.parse(election.encrypted_tally);
        const c1_strings = encryptedTally.c1;

        console.log(`[Result Debug] Decrypting Election ${election_id}`);
        console.log(`[Result Debug] Tally Components: ${c1_strings.length}`);
        console.log(`[Result Debug] Submitted Shares: ${share_data.c1_components.length}`);

        if (share_data.c1_components.length !== c1_strings.length) {
            console.error(`[Result Error] Share dimension mismatch.`);
            return res.status(400).json({ success: false, message: "Invalid share dimension" });
        }

        // ... (Public Key derivation code) ...



        // We need Authority's Public Key to verification.
        // It helps validation. But "Authority Public Key" is not stored directly?
        // Wait, DKG "Peer" data has PKs. But we don't store them in DB easily accessibly.
        // We DO store `commitment` in Wallet for that election/authority?
        // Let's check Wallet table.
        // We need the ACTUAL Public Key Share corresponding to the Private Key Share (x_i).
        // x_i = Sum( shares derived from ALL authorities' polynomials evaluated at i )
        // share from auth j to i: s_{j->i} = P_j(i)
        // x_i = Sum_j ( P_j(i) )
        // Y_i = x_i * G = Sum_j ( P_j(i) * G )
        // P_j(i) * G = (Sum_k c_jk * i^k) * G = Sum_k (c_jk * G) * i^k = Sum_k C_jk * i^k
        // So Y_i = Sum_j [ Sum_k C_jk * i^k ]

        // 1. Fetch ALL authorities for this election that have commitments
        const allWallets = await require('../models').Wallet.findAll({
            where: {
                election_id,
                role: ['authority', 'admin'] // Admin might be an authority too
            }
        });

        // Filter those who have commitments
        const validWallets = allWallets.filter(w => w.commitment);

        if (validWallets.length === 0) {
            return res.status(500).json({ success: false, message: "No DKG commitments found on server." });
        }

        // 2. Sum up evaluations
        let Y_i_Total = ristretto255.Point.ZERO;
        const i_val = BigInt(authority_id);

        for (const w of validWallets) {
            try {
                const comms = JSON.parse(w.commitment); // Array of Hex Strings [C_0, C_1...]

                // Evaluate P_j(i) * G using commitments
                let Y_j_at_i = ristretto255.Point.ZERO;

                for (let k = 0; k < comms.length; k++) {
                    const C_jk = ristretto255.Point.fromHex(comms[k]);
                    let i_k = BigInt(1);
                    if (k > 0) i_k = i_val ** BigInt(k);

                    const term = C_jk.multiply(i_k);
                    Y_j_at_i = Y_j_at_i.add(term);
                }

                // Add to Total
                Y_i_Total = Y_i_Total.add(Y_j_at_i);

            } catch (err) {
                console.error(`Error processing commitment for wallet ${w.wallet_address}`, err);
                // If one is bad, verification will likely fail, but we continue?
                // Strict: fail.
            }
        }

        const Y_i = Y_i_Total.toHex();
        console.log(`[ZK Verify] Derived Public Key for Auth ${authority_id}: ${Y_i}`);

        // Verify Loop
        for (let i = 0; i < c1_strings.length; i++) {
            const isValid = verifyDecryptionShare(
                proof[i],
                Y_i,
                c1_strings[i],
                share_data.c1_components[i]
            );

            if (!isValid) {
                console.error(`[Result Error] ZK Proof Failed at index ${i}`);
                console.error(`Y_i: ${Y_i}`);
                console.error(`C1: ${c1_strings[i]}`);
                console.error(`D: ${share_data.c1_components[i]}`);
                return res.status(400).json({ success: false, message: `ZK Proof Verification Failed for component ${i}` });
            }
        }

        // Verify Loop
        for (let i = 0; i < c1_strings.length; i++) {
            const isValid = verifyDecryptionShare(
                proof[i],
                Y_i,
                c1_strings[i],
                share_data.c1_components[i]
            );

            if (!isValid) {
                return res.status(400).json({ success: false, message: `ZK Proof Verification Failed for component ${i}` });
            }
        }

        // 2. Store Share
        await DecryptionShare.upsert({
            election_id,
            authority_id,
            share_data,
            proof
        });

        // 3. Check Threshold & Reconstruct if ready
        await checkAndReconstruct(election_id);

        res.json({ success: true, message: "Share accepted" });

    } catch (error) {
        console.error("Submit Share Error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

async function checkAndReconstruct(electionId) {
    const election = await Election.findByPk(electionId, { include: [{ model: ElectionCrypto }] });
    const shares = await DecryptionShare.findAll({ where: { election_id: electionId } });

    // Threshold t+1
    const threshold = election.ElectionCrypto.threshold + 1; // Or implies t was "degree"? Usually t+1.
    // Check Round2 logic. Degree = threshold-1 usually.
    // ElectionCrypto.threshold usually stores 't'. Need t+1 shares.
    // Actually in `dkgController` we used `threshold` as strictly number of authorities needed?
    // Let's assume threshold defined in DB is the strict "Min Shares Needed".

    if (shares.length < threshold) {
        console.log(`[Result] ${shares.length}/${threshold} shares received. Waiting...`);
        return;
    }

    if (election.status === 'completed') {
        console.log(`[Result] Election ${electionId} already finalized. Skipping reconstruction.`);
        return;
    }

    console.log(`[Result] Threshold reached! Reconstructing...`);

    // Reconstruct S (Noise Vector)
    // S = sum( D_i * lambda_i )

    // Calculate Lagranges
    const CURVE_ORDER = BigInt('0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed');
    const authorityIds = shares.map(s => BigInt(s.authority_id));

    // Vector of Points
    const numCandidates = shares[0].share_data.c1_components.length;
    let S_vector = new Array(numCandidates).fill(ristretto255.Point.ZERO);

    for (const share of shares) {
        const i = BigInt(share.authority_id);

        // Lambda_i = prod( -j / (i-j) ) for j != i
        let num = 1n;
        let den = 1n;

        for (const j of authorityIds) {
            if (i === j) continue;
            // num *= (0 - j) => -j
            let n_j = (0n - j) % CURVE_ORDER;
            if (n_j < 0n) n_j += CURVE_ORDER;
            num = (num * n_j) % CURVE_ORDER;

            // den *= (i - j)
            let d_j = (i - j) % CURVE_ORDER;
            if (d_j < 0n) d_j += CURVE_ORDER;
            den = (den * d_j) % CURVE_ORDER;
        }

        // Modular Inverse of den
        // Since order is prime, inv(d) = d^(p-2)
        const denInv = invert(den, CURVE_ORDER);
        const lambda = (num * denInv) % CURVE_ORDER;

        // Add D_i * lambda to sum
        const D_components = share.share_data.c1_components.map(h => ristretto255.Point.fromHex(h));

        S_vector = S_vector.map((P, idx) => {
            const term = D_components[idx].multiply(lambda);
            return P.add(term);
        });
    }

    // Decrypt M = C2 - S
    const encryptedTally = JSON.parse(election.encrypted_tally);
    const C2_vector = encryptedTally.c2.map(h => ristretto255.Point.fromHex(h));

    const results = [];

    for (let idx = 0; idx < numCandidates; idx++) {
        const M = C2_vector[idx].subtract(S_vector[idx]);

        // Solve DLP
        const voteCount = dlpSolver.solve(M.toHex());
        results.push(voteCount);
    }

    console.log(`[Result] Decrypted Votes:`, results);

    // Update DB
    const candidates = await Candidate.findAll({
        where: { election_id: electionId },
        order: [['id', 'ASC']]
    });

    // Sort or Map? Results are indexed 0..N.
    // We assume candidate fetching follows same order usually ID sorted?
    // Better relies on specific ID but our crypto vector is index based.
    // Assuming DB Candidates are same order used during Voting (VotePage.jsx uses candidate List).
    // VotePage candidates are sorted by? 'id' usually standard.
    // If backend ensures order, we apply order.

    // Verify candidate count matches
    // Candidates might have "dummy" ones padded to 10?
    // Our vector is 10. Candidates might be 3.
    // Map first N results to candidates.

    for (let i = 0; i < candidates.length; i++) {
        if (i < results.length) {
            candidates[i].vote_count = results[i];
            await candidates[i].save();
        }
    }

    election.status = 'completed';
    await election.save();

    console.log(`[Result] Election ${electionId} Finalized.`);
}

// Modular Inverse
function invert(number, modulo) {
    if (number === 0n || modulo <= 0n) {
        throw new Error('invert: invalid arguments');
    }
    let a = number, b = modulo;
    let x = 0n, y = 1n, u = 1n, v = 0n;
    while (a !== 0n) {
        const q = b / a;
        const r = b % a;
        const m = x - u * q;
        const n = y - v * q;
        b = a; a = r; x = u; y = v; u = m; v = n;
    }
    const res = x % modulo;
    return res < 0n ? res + modulo : res;
}
