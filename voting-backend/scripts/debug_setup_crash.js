const db = require('../models');
const Election = db.Election;
const Wallet = db.Wallet;
const Candidate = db.Candidate;

const debugSetup = async () => {
    const election_id = 'alonso';
    console.log(`[Debug] Simulating setup for ${election_id}`);

    try {
        const election = await Election.findByPk(election_id);
        if (!election) {
            console.error('Election not found');
            return;
        }
        console.log('[Debug] Election found.');

        // Update details
        election.start_time = new Date();
        election.end_time = new Date(Date.now() + 86400000);
        election.result_time = new Date(Date.now() + 172800000);
        await election.save();
        console.log('[Debug] Election updated.');

        // Add Candidates
        const candidates = [
            { candidate_name: 'Debug Candidate A', symbol_name: 'DA' },
            { candidate_name: 'Debug Candidate B', symbol_name: 'DB' }
        ];

        const candidateData = candidates.map(c => ({
            election_id,
            candidate_name: c.candidate_name,
            symbol_name: c.symbol_name
        }));

        console.log('[Debug] Bulk Creating Candidates...');
        await Candidate.bulkCreate(candidateData);
        console.log('[Debug] Candidates created.');

        // Test Authorities Logic
        console.log('[Debug] Testing Authorities Logic...');
        const authWallet = '0xTestAuthWallet123';

        const existingWallet = await Wallet.findOne({
            where: { wallet_address: authWallet, election_id }
        });

        if (!existingWallet) {
            await Wallet.create({
                wallet_address: authWallet,
                election_id,
                role: 'authority',
                authority_id: 99
            });
            console.log('[Debug] Authority created.');
        } else {
            console.log('[Debug] Authority already exists. Skipping create.');
        }

        console.log('[Debug] Setup simulation successful.');

    } catch (error) {
        console.error('[Debug] CRASH DETECTED:');
        console.error(error);
    } finally {
        await db.sequelize.close();
    }
};

debugSetup();
