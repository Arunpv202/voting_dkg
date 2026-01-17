const db = require('../models');
const Election = db.Election;
const RegistrationToken = db.RegistrationToken;

const debugCommitments = async () => {
    const election_id = 'alonso';
    console.log(`Debugging commitments for election_id: ${election_id}`);

    try {
        console.log('1. Fetching Election...');
        const election = await Election.findByPk(election_id);

        if (!election) {
            console.log('Election NOT FOUND');
        } else {
            console.log(`Election Found: ${election.election_name}`);
            console.log(`Merkle Root: ${election.merkle_root}`);
        }

        console.log('2. Fetching Tokens...');
        const tokens = await RegistrationToken.findAll({
            where: {
                election_id: election_id,
                status: 'used'
            },
            attributes: ['commitment']
        });

        console.log(`Tokens Found: ${tokens.length}`);

        const commitments = tokens
            .map(t => t.commitment)
            .filter(Boolean)
            .sort();

        console.log(`Valid Commitments: ${commitments.length}`);
        console.log('Commitments:', commitments);

    } catch (error) {
        console.error('ERROR during debug script:', error);
    } finally {
        await db.sequelize.close();
    }
};

debugCommitments();
