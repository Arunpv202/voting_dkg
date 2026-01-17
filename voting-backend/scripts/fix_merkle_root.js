const db = require('../models');
const Election = db.Election;
const RegistrationToken = db.RegistrationToken;
const MerkleTreeService = require('../utils/merkleTree');

const fixMerkleRoot = async () => {
    const election_id = 'alonso';
    console.log(`Checking Merkle Root for ${election_id}...`);

    try {
        const election = await Election.findByPk(election_id);
        if (!election) {
            console.error('Election not found');
            return;
        }

        const tokens = await RegistrationToken.findAll({
            where: {
                election_id,
                status: 'used'
            }
        });

        // Backend Sorting Logic match
        const commitments = tokens.map(t => t.commitment).filter(c => c).sort();

        console.log(`Found ${commitments.length} commitments.`);

        if (commitments.length === 0) {
            console.log("No commitments found.");
            return;
        }

        const merkleService = new MerkleTreeService(commitments);
        const calculatedRoot = merkleService.getRoot();
        const storedRoot = election.merkle_root;

        console.log(`Stored Root:     ${storedRoot}`);
        console.log(`Calculated Root: ${calculatedRoot}`);

        if (storedRoot !== calculatedRoot) {
            console.log("Mismatch detected! Updating stored root...");
            election.merkle_root = calculatedRoot;
            await election.save();
            console.log("Root updated successfully.");
        } else {
            console.log("Roots match. No update needed.");
        }

    } catch (error) {
        console.error('Error:', error);
    } finally {
        await db.sequelize.close();
    }
};

fixMerkleRoot();
