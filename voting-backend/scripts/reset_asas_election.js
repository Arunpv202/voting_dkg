const db = require('../models');

async function resetAsasElection() {
    try {
        console.log('🔄 Resetting DKG for election "asas"...');

        const electionId = 'asas';

        // 1. Reset ElectionCrypto Status
        console.log('Update ElectionCrypto status to round1...');
        const [updatedCrypto] = await db.ElectionCrypto.update(
            {
                status: 'round1',
                election_pk: null
            },
            { where: { election_id: electionId } }
        );
        console.log(`Updated ${updatedCrypto} ElectionCrypto records.`);

        // 2. Clear Wallet PKs and Commitments
        console.log('Clearing Wallet keys and commitments...');
        const [updatedWallets] = await db.Wallet.update(
            { pk: null, commitment: null },
            {
                where: {
                    election_id: electionId,
                    // safe clause if you only want to hit authorities, but actually all wallets in this election shouldn't have DKG data if we reset
                }
            }
        );
        console.log(`Cleared DKG data for ${updatedWallets} wallets.`);

        // 3. Delete Encrypted Shares
        if (db.EncryptedShare) {
            console.log('Deleting EncryptedShares...');
            const deletedShares = await db.EncryptedShare.destroy({
                where: { election_id: electionId }
            });
            console.log(`Deleted ${deletedShares} encrypted shares.`);
        }

        console.log('✅ Election "asas" reset to Round 1 successfully.');
        process.exit(0);

    } catch (error) {
        console.error('❌ Error resetting election:', error);
        process.exit(1);
    }
}

resetAsasElection();
