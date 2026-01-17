const db = require('../models');
const Election = db.Election;

const updateElection = async () => {
    try {
        const electionId = 'alonso'; // As per user request, assuming this is the ID or we search by name

        // Find by Primary Key first, if not found, try by name
        let election = await Election.findByPk(electionId);

        if (!election) {
            console.log(`Election with ID '${electionId}' not found. Searching by name...`);
            election = await Election.findOne({ where: { election_name: electionId } });
        }

        if (!election) {
            console.error(`Election '${electionId}' not found!`);
            process.exit(1);
        }

        // Set times for today (2026-01-17)
        // User provided: Start 10:52, End 11:30
        const dateStr = '2026-01-17';

        // Construct ISO strings assuming local time context or acceptable format
        // Javascript Date constructor with string parses nicely
        const startTime = new Date(`${dateStr}T10:52:00`);
        const endTime = new Date(`${dateStr}T11:30:00`);

        console.log(`Updating '${election.election_name}' (${election.election_id})...`);
        console.log(`Old Start: ${election.start_time}`);
        console.log(`Old End: ${election.end_time}`);

        election.start_time = startTime;
        election.end_time = endTime;

        await election.save();

        console.log(`New Start: ${election.start_time}`);
        console.log(`New End: ${election.end_time}`);
        console.log('Update successful!');

    } catch (error) {
        console.error('Error updating election:', error);
    } finally {
        await db.sequelize.close(); // Close DB connection
    }
};

updateElection();
