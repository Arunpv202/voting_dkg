const db = require('../models');
const RegistrationToken = db.RegistrationToken;
const MerkleTreeService = require('../utils/merkleTree');

const STALE_ROOT = '0x3ac4c81cbe98842d30c5e44153cea5953da8b966f5a4aa477a40f799cdaced2f';

const combinations = (arr) => {
    const result = [];
    const f = (prefix, arr) => {
        for (let i = 0; i < arr.length; i++) {
            result.push([...prefix, arr[i]]);
            f([...prefix, arr[i]], arr.slice(i + 1));
        }
    };
    f([], arr);
    return result;
};

const debugRoots = async () => {
    const election_id = 'alonso';
    try {
        const tokens = await RegistrationToken.findAll({
            where: { election_id, status: 'used' }
        });

        const commitments = tokens.map(t => t.commitment).filter(c => c).sort();
        console.log(`Commitments found: ${commitments.length}`);

        // Print all commitments
        commitments.forEach((c, i) => console.log(`C${i}: ${c}`));

        const subsets = combinations(commitments);
        let matchFound = false;

        console.log('\nChecking subsets...');
        subsets.forEach(subset => {
            // Sort subset as backend does
            const sortedSubset = subset.sort();
            const service = new MerkleTreeService(sortedSubset);
            const root = service.getRoot();

            if (root === STALE_ROOT) {
                console.log(`\nMATCH FOUND!`);
                console.log(`The stale root matches exactly ${subset.length} commitments:`);
                subset.forEach(c => console.log(` - ${c}`));
                matchFound = true;
            }
        });

        if (!matchFound) {
            console.log("\nNo subset match found. Validating library versions...");
            // Manual test with 3 commitments to see 'current' root
            const service = new MerkleTreeService(commitments);
            console.log(`Current Root (All 3): ${service.getRoot()}`);
        }

    } catch (error) {
        console.error(error);
    } finally {
        await db.sequelize.close();
    }
};

debugRoots();
