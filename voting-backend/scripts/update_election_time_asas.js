const db = require('../models');
const Election = db.Election;

const updateElection = async () => {
    const election_id = 'asas';
    console.log(`Updating timing for election_id: ${election_id}`);

    try {
        const election = await Election.findByPk(election_id);

        if (!election) {
            console.log('Election NOT FOUND');
            return;
        }

        // Target Times (IST +05:30)
        // Start: 16:47
        // End: 17:30
        const startDate = new Date('2026-01-17T16:47:00+05:30');
        const endDate = new Date('2026-01-17T17:30:00+05:30');

        console.log(`Setting Start Time: ${startDate.toISOString()}`);
        console.log(`Setting End Time:   ${endDate.toISOString()}`);

        election.start_time = startDate;
        election.end_time = endDate;

        // Also ensure status allows it to be seen as upcoming/ongoing properly if needed,
        // but user only asked for time change.

        await election.save();
        console.log('Successfully updated election timing.');

    } catch (error) {
        console.error('ERROR updating election:', error);
    } finally {
        await db.sequelize.close();
    }
};

updateElection();
