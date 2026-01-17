const db = require('../models');

async function updateElectionTime() {
    try {
        const electionId = 'asas';

        // Define 'now' based on user's local date (Assuming 2026-01-17)
        // User requesting 14:32 to 15:00
        // We will explicitly set the ISO strings with offset
        const startTime = new Date('2026-01-17T14:32:00+05:30');
        const endTime = new Date('2026-01-17T15:00:00+05:30');

        console.log(`Updating Election ${electionId}...`);
        console.log(`New Start: ${startTime.toISOString()}`);
        console.log(`New End:   ${endTime.toISOString()}`);

        const result = await db.Election.update(
            {
                start_time: startTime,
                end_time: endTime
            },
            {
                where: { election_id: electionId }
            }
        );

        if (result[0] > 0) {
            console.log('✅ Election time updated successfully.');
        } else {
            console.error('❌ Election not found or no changes made.');
        }

    } catch (error) {
        console.error('Error updating election time:', error);
    } finally {
        await db.sequelize.close();
    }
}

updateElectionTime();
