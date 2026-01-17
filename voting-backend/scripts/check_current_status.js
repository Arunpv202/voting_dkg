const db = require('../models');
const Election = db.Election;
const RegistrationToken = db.RegistrationToken;
const MerkleTreeService = require('../utils/merkleTree');

const checkStatus = async () => {
    const election_id = 'alonso';
    try {
        const election = await Election.findByPk(election_id);
        const tokens = await RegistrationToken.findAll({ where: { election_id, status: 'used' } });

        const commitments = tokens.map(t => t.commitment).filter(c => c).sort();
        const merkleService = new MerkleTreeService(commitments);
        const correctRoot = merkleService.getRoot();

        console.log(`Stored Root:  ${election.merkle_root}`);
        console.log(`Correct Root: ${correctRoot}`);

        if (election.merkle_root !== correctRoot) {
            console.log("Still Mismatched! Fixing...");
            election.merkle_root = correctRoot;
            await election.save();
            console.log("Fixed.");
        } else {
            console.log("Roots Match. System is consistent.");
        }

    } catch (error) {
        console.error(error);
    } finally {
        await db.sequelize.close();
    }
};

checkStatus();
