const db = require('../models');
const Election = db.Election;
const RegistrationToken = db.RegistrationToken;

const debugTimestamps = async () => {
    const election_id = 'alonso';
    try {
        const election = await Election.findByPk(election_id);
        if (!election) {
            console.log('Election not found');
            return;
        }

        const tokens = await RegistrationToken.findAll({
            where: { election_id, status: 'used' }
        });

        console.log(`\n--- Chronological Event Log ---`);

        // Election Root Generation Time (Approximated by updatedAt as root save updates it)
        console.log(`Election Updated (Root Saved): ${election.updatedAt.toISOString()} (Timestamp: ${election.updatedAt.getTime()})`);

        console.log(`\nToken Registration Times:`);
        tokens.forEach((t, i) => {
            const time = t.used_at || t.updatedAt;
            const diff = time.getTime() - election.updatedAt.getTime();
            const status = diff > 0 ? "⚠️ AFTER Root Gen" : "✅ BEFORE Root Gen";

            console.log(`Token ${i + 1} (${t.token.substring(0, 8)}...): ${time.toISOString()} | Diff: ${diff / 1000}s | ${status}`);
        });

    } catch (error) {
        console.error(error);
    } finally {
        await db.sequelize.close();
    }
};

debugTimestamps();
