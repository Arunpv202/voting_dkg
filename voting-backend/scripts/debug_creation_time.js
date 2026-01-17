const db = require('../models');
const Election = db.Election;
const RegistrationToken = db.RegistrationToken;

const debugCreationTime = async () => {
    const election_id = 'alonso';
    try {
        const election = await Election.findByPk(election_id);
        const tokens = await RegistrationToken.findAll({ where: { election_id, status: 'used' } });

        console.log(`\n--- Timing Analysis ---`);
        console.log(`Election Created:      ${election.createdAt.toISOString()}`);
        const timerFiredAt = new Date(election.createdAt.getTime() + 60000); // +1 minute
        console.log(`Timer Fired (~approx): ${timerFiredAt.toISOString()}`);

        tokens.forEach((t, i) => {
            const time = t.used_at || t.updatedAt;
            const diff = time.getTime() - timerFiredAt.getTime();
            const status = diff > 0 ? "⚠️ Registered AFTER Timer" : "✅ Registered BEFORE Timer";

            console.log(`User ${i + 1} (${t.token.substring(0, 8)}...): ${time.toISOString()} | Diff: ${diff / 1000}s | ${status}`);
        });

    } catch (error) {
        console.error(error);
    } finally {
        await db.sequelize.close();
    }
};

debugCreationTime();
