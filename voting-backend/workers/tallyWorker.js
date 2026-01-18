const cron = require('node-cron');
const db = require('../models');
const { ristretto255 } = require('@noble/curves/ed25519.js');

const Election = db.Election;
const EncryptedVote = db.EncryptedVote;

// Constants (must match frontend/circuit)
const MAX_CANDIDATES = 10;

// Helper to convert Point to Hex
const toHex = (p) => p.toHex();

const runTallyWorker = () => {
    console.log('[TallyWorker] Service Started. Polling Interval: 2 minutes.');

    // Run every 1 minute for faster response
    cron.schedule('* * * * *', async () => {
        try {
            const now = new Date();
            console.log(`[TallyWorker] --------------------------------------------------`);
            console.log(`[TallyWorker] Polling Cycle Start: ${now.toISOString()}`);

            const { Op } = require('sequelize');

            // Find elections active but expired
            const endedElections = await Election.findAll({
                where: {
                    status: { [Op.notIn]: ['ended', 'completed'] },
                    end_time: { [Op.lt]: now }
                }
            });

            if (endedElections.length === 0) {
                console.log('[TallyWorker] No active elections have triggered "End Condition". Waiting...');
            } else {
                console.log(`[TallyWorker] Found ${endedElections.length} elections to process.`);
            }

            for (const election of endedElections) {
                console.log(`[TallyWorker] processing election: "${election.election_name}" (ID: ${election.election_id})`);
                console.log(`[TallyWorker] Reason: EndTime (${election.end_time}) < Now (${now})`);
                await processElectionTally(election);
            }
            console.log(`[TallyWorker] Polling Cycle Finished.`);

        } catch (err) {
            console.error('[TallyWorker] CRITICAL ERROR in poll loop:', err);
        }
    });
};

const processElectionTally = async (election) => {
    const electionId = election.election_id;
    const startTimeData = Date.now();
    console.log(`[TallyWorker] >> Starting Tally Logic for ${electionId}`);

    try {
        // 1. Fetch all encrypted votes
        const votes = await EncryptedVote.findAll({ where: { election_id: electionId } });
        console.log(`[TallyWorker]    Fetched ${votes.length} encrypted votes from DB.`);

        if (votes.length === 0) {
            console.log(`[TallyWorker]    No votes found. Setting status to 'ended' with empty tally.`);
            election.status = 'ended';
            election.encrypted_tally = JSON.stringify({ c1: [], c2: [] });
            await election.save();
            return;
        }

        // 2. Initialize Accumulators
        let C1_Sum = new Array(MAX_CANDIDATES).fill(ristretto255.Point.ZERO);
        let C2_Sum = new Array(MAX_CANDIDATES).fill(ristretto255.Point.ZERO);

        console.log(`[TallyWorker]    Summing up ${votes.length} votes (Candidates: ${MAX_CANDIDATES})...`);

        // 3. Summation
        votes.forEach((vote, idx) => {
            let c1_hex_arr = typeof vote.c1 === 'string' ? JSON.parse(vote.c1) : vote.c1;
            let c2_hex_arr = typeof vote.c2 === 'string' ? JSON.parse(vote.c2) : vote.c2;

            for (let i = 0; i < MAX_CANDIDATES; i++) {
                if (c1_hex_arr[i]) {
                    const p1 = ristretto255.Point.fromHex(c1_hex_arr[i]);
                    C1_Sum[i] = C1_Sum[i].add(p1);
                }
                if (c2_hex_arr[i]) {
                    const p2 = ristretto255.Point.fromHex(c2_hex_arr[i]);
                    C2_Sum[i] = C2_Sum[i].add(p2);
                }
            }
        });

        const c1_strings = C1_Sum.map(p => p.toHex());
        const c2_strings = C2_Sum.map(p => p.toHex());

        // 5. Save
        election.status = 'ended';
        election.encrypted_tally = JSON.stringify({ c1: c1_strings, c2: c2_strings });
        await election.save();

        const duration = Date.now() - startTimeData;
        console.log(`[TallyWorker] >> SUCCESS: Election ${electionId} marked as ENDED.`);
        console.log(`[TallyWorker]    Tally stored. Calculation time: ${duration}ms.`);

    } catch (error) {
        console.error(`[TallyWorker] >> FAILURE: Could not tally election ${electionId}:`, error);
    }
};

module.exports = runTallyWorker;
