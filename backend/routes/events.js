
const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');


// POST: Create a new event
router.post(
    '/',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const {
                title,
                description,
                category,
                venue,
                event_date,
                start_time,
                end_time,
                registration_fee,
                budget,
                capacity
            } = req.body;

            if (!title || !title.trim() || !event_date) {
                return res.status(400).json({
                    success: false,
                    message: 'Event title and date are required.'
                });
            }

            const fee = Number(registration_fee ?? 0);
            const eventBudget = Number(budget ?? 0);

            if (!Number.isFinite(eventBudget) || eventBudget < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Budget must be zero or greater.'
                });
            }           
            const eventCapacity =
                capacity === '' || capacity === null || capacity === undefined
                    ? null
                    : Number(capacity);

            if (!Number.isFinite(fee) || fee < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Registration fee must be zero or greater.'
                });
            }

            if (
                eventCapacity !== null &&
                (!Number.isInteger(eventCapacity) || eventCapacity <= 0)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Capacity must be a positive whole number.'
                });
            }

            const [result] = await db.execute(
                `INSERT INTO events (
                    organizer_id, title, description, category, venue,
                    event_date, start_time, end_time,
                    registration_fee, budget, capacity, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
                [
                    req.session.user.user_id,
                    title.trim(),
                    description || null,
                    category || null,
                    venue || null,
                    event_date,
                    start_time || null,
                    end_time || null,
                    fee,
                    eventBudget,
                    eventCapacity
                ]
            );

            res.status(201).json({
                success: true,
                message: 'Event created successfully as a draft.',
                event_id: result.insertId
            });

        } catch (error) {
            console.error('Error creating event:', error);
            res.status(500).json({
                success: false,
                message: 'Could not create event.'
            });
        }
    }
);


// GET: Retrieve events created by the logged-in organizer
router.get(
    '/mine',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const [events] = await db.execute(
                `SELECT
                    event_id, title, description, category, venue,
                    event_date, start_time, end_time,
                    registration_fee, budget, capacity, status, created_at
                FROM events
                 WHERE organizer_id = ?
                 ORDER BY created_at DESC`,
                [req.session.user.user_id]
            );

            res.json({
                success: true,
                count: events.length,
                events
            });

        } catch (error) {
            console.error('Error retrieving organizer events:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve your events.'
            });
        }
    }
);


// PUT: Update an existing event
router.put(
    '/:eventId',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const eventId = Number(req.params.eventId);

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const {
                title,
                description,
                category,
                venue,
                event_date,
                start_time,
                end_time,
                registration_fee,
                budget,
                capacity
            } = req.body;

            if (!title || !title.trim() || !event_date) {
                return res.status(400).json({
                    success: false,
                    message: 'Event title and date are required.'
                });
            }

            const fee = Number(registration_fee ?? 0);
            const eventBudget = Number(budget ?? 0);

            if (!Number.isFinite(eventBudget) || eventBudget < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Budget must be zero or greater.'
                });
            }
            const eventCapacity =
                capacity === '' || capacity === null || capacity === undefined
                    ? null
                    : Number(capacity);

            if (!Number.isFinite(fee) || fee < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Registration fee must be zero or greater.'
                });
            }

            if (
                eventCapacity !== null &&
                (!Number.isInteger(eventCapacity) || eventCapacity <= 0)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Capacity must be a positive whole number.'
                });
            }

            if (
                start_time &&
                end_time &&
                end_time <= start_time
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'End time must be later than start time.'
                });
            }

            const [existing] = await db.execute(
                `SELECT event_id
                 FROM events
                 WHERE event_id = ? AND organizer_id = ?`,
                [eventId, req.session.user.user_id]
            );

            if (existing.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Event not found or you do not own this event.'
                });
            }

            const [registrationRows] = await db.execute(
                `SELECT COUNT(*) AS confirmed_count
                 FROM event_registrations
                 WHERE event_id = ?
                   AND registration_status = 'confirmed'`,
                [eventId]
            );

            const confirmedCount = Number(registrationRows[0].confirmed_count);

            if (
                eventCapacity !== null &&
                eventCapacity < confirmedCount
            ) {
                return res.status(400).json({
                    success: false,
                    message: `Capacity cannot be lower than the ${confirmedCount} confirmed registrations.`
                });
            }

            await db.execute(
                `UPDATE events
                 SET
                    title = ?,
                    description = ?,
                    category = ?,
                    venue = ?,
                    event_date = ?,
                    start_time = ?,
                    end_time = ?,
                    registration_fee = ?,
                    budget = ?,
                    capacity = ?
                 WHERE event_id = ?
                   AND organizer_id = ?`,
                [
                    title.trim(),
                    description || null,
                    category || null,
                    venue || null,
                    event_date,
                    start_time || null,
                    end_time || null,
                    fee,
                    eventBudget,
                    eventCapacity,
                    eventId,
                    req.session.user.user_id
                ]
            );

            res.json({
                success: true,
                message: 'Event updated successfully.'
            });

        } catch (error) {
            console.error('Error updating event:', error);
            res.status(500).json({
                success: false,
                message: 'Could not update event.'
            });
        }
    }
);


// DELETE: Permanently delete a draft event with no registrations
router.delete(
    '/:eventId',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const eventId = Number(req.params.eventId);

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const [events] = await db.execute(
                `SELECT event_id, status
                 FROM events
                 WHERE event_id = ?
                   AND organizer_id = ?`,
                [eventId, req.session.user.user_id]
            );

            if (events.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Event not found or you do not own this event.'
                });
            }

            if (events[0].status !== 'draft') {
                return res.status(400).json({
                    success: false,
                    message: 'Only draft events can be permanently deleted. Published events should be cancelled instead.'
                });
            }

            const [registrations] = await db.execute(
                `SELECT COUNT(*) AS registration_count
                 FROM event_registrations
                 WHERE event_id = ?`,
                [eventId]
            );

            if (Number(registrations[0].registration_count) > 0) {
                return res.status(400).json({
                    success: false,
                    message: 'This event has registrations and cannot be permanently deleted.'
                });
            }

            await db.execute(
                `DELETE FROM events
                 WHERE event_id = ?
                   AND organizer_id = ?
                   AND status = 'draft'`,
                [eventId, req.session.user.user_id]
            );

            res.json({
                success: true,
                message: 'Draft event deleted successfully.'
            });

        } catch (error) {
            console.error('Error deleting event:', error);
            res.status(500).json({
                success: false,
                message: 'Could not delete event.'
            });
        }
    }
);


// PUT: Publish a draft event
router.put(
    '/:eventId/publish',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const eventId = Number(req.params.eventId);

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const [result] = await db.execute(
                `UPDATE events
                 SET status = 'published'
                 WHERE event_id = ?
                   AND organizer_id = ?
                   AND status = 'draft'
                   AND event_date >= CURDATE()`,
                [eventId, req.session.user.user_id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Draft event not found, or its date has passed.'
                });
            }

            res.json({
                success: true,
                message: 'Event published successfully.'
            });

        } catch (error) {
            console.error('Error publishing event:', error);
            res.status(500).json({
                success: false,
                message: 'Could not publish event.'
            });
        }
    }
);


// GET: Retrieve all published events
router.get(
    '/published',
    requireLogin,
    requireRole('participant', 'organizer', 'admin'),
    async (req, res) => {
        try {
            const [events] = await db.query(`
                SELECT
                    event_id, organizer_id, title, description,
                    category, venue, event_date, start_time, end_time,
                    registration_fee, capacity, status
                FROM events
                WHERE status = 'published'
                  AND event_date >= CURDATE()
                ORDER BY event_date ASC, start_time ASC
            `);

            res.json({
                success: true,
                count: events.length,
                events
            });

        } catch (error) {
            console.error('Error retrieving published events:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve events.'
            });
        }
    }
);


// GET: Retrieve details of one published event
router.get(
    '/published/:eventId',
    requireLogin,
    requireRole('participant', 'organizer', 'admin'),
    async (req, res) => {
        try {
            const eventId = Number(req.params.eventId);

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const [events] = await db.query(
                `SELECT
                    event_id, organizer_id, title, description,
                    category, venue, event_date, start_time, end_time,
                    registration_fee, capacity, status
                 FROM events
                 WHERE event_id = ?
                   AND status = 'published'`,
                [eventId]
            );

            if (events.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Event not found.'
                });
            }

            res.json({
                success: true,
                event: events[0]
            });

        } catch (error) {
            console.error('Error retrieving event details:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve event details.'
            });
        }
    }
);

// POST: Register the logged-in participant for an event
router.post(
    '/:eventId/register',
    requireLogin,
    requireRole('participant'),
    async (req, res) => {
        let connection;

        try {
            const eventId = Number(req.params.eventId);
            const participantId = req.session.user.user_id;

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            connection = await db.getConnection();
            await connection.beginTransaction();

            // Lock the event while checking its availability
            const [events] = await connection.execute(
                `SELECT event_id, registration_fee, capacity
                 FROM events
                 WHERE event_id = ?
                   AND status = 'published'
                   AND event_date >= CURDATE()
                 FOR UPDATE`,
                [eventId]
            );

            if (events.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'This event is unavailable for registration.'
                });
            }

            const event = events[0];
            const fee = Number(event.registration_fee);

            // Check for an existing registration
            const [existing] = await connection.execute(
                `SELECT registration_id
                 FROM event_registrations
                 WHERE event_id = ?
                   AND participant_id = ?`,
                [eventId, participantId]
            );

            if (existing.length > 0) {
                await connection.rollback();
                return res.status(409).json({
                    success: false,
                    message: 'You have already registered for this event.'
                });
            }

            // Check event capacity
            if (event.capacity !== null) {
                const [counts] = await connection.execute(
                    `SELECT COUNT(*) AS registration_count
                     FROM event_registrations
                     WHERE event_id = ?
                       AND registration_status IN ('confirmed', 'pending_payment')`,
                    [eventId]
                );

                if (Number(counts[0].registration_count) >= Number(event.capacity)) {
                    await connection.rollback();
                    return res.status(400).json({
                        success: false,
                        message: 'Sorry, this event has reached its capacity.'
                    });
                }
            }

            // Free events are confirmed immediately.
            // Paid events remain pending until payment succeeds.
            const registrationStatus = fee === 0
                ? 'confirmed'
                : 'pending_payment';

            const [registrationResult] = await connection.execute(
                `INSERT INTO event_registrations
                    (event_id, participant_id, registration_status)
                 VALUES (?, ?, ?)`,
                [eventId, participantId, registrationStatus]
            );

            let paymentId = null;

            // Create a pending payment for paid events
            if (fee > 0) {
                const [paymentResult] = await connection.execute(
                    `INSERT INTO payments
                        (registration_id, amount, payment_method, payment_status)
                     VALUES (?, ?, 'simulated', 'pending')`,
                    [registrationResult.insertId, fee]
                );

                paymentId = paymentResult.insertId;
            }

            await connection.commit();

            res.status(201).json({
                success: true,
                message: fee === 0
                    ? 'You have successfully registered for this free event!'
                    : 'Registration created. Payment is pending.',
                registration_id: registrationResult.insertId,
                registration_status: registrationStatus,
                payment_id: paymentId
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            // Handle duplicate registration constraint
            if (error.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({
                    success: false,
                    message: 'You have already registered for this event.'
                });
            }

            console.error('Participant registration error:', error);

            res.status(500).json({
                success: false,
                message: 'Could not complete event registration.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

// PUT: Cancel a published event
router.put(
    '/:eventId/cancel',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const eventId = Number(req.params.eventId);

            if (!Number.isInteger(eventId) || eventId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid event ID.'
                });
            }

            const [result] = await db.execute(
                `UPDATE events
                 SET status = 'cancelled'
                 WHERE event_id = ?
                   AND organizer_id = ?
                   AND status = 'published'`,
                [eventId, req.session.user.user_id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Published event not found or already cancelled.'
                });
            }

            res.json({
                success: true,
                message: 'Event cancelled successfully.'
            });

        } catch (error) {
            console.error('Error cancelling event:', error);

            res.status(500).json({
                success: false,
                message: 'Could not cancel event.'
            });
        }
    }
);

// GET: Retrieve registrations belonging to the logged-in participant
router.get(
    '/my-registrations',
    requireLogin,
    requireRole('participant'),
    async (req, res) => {
        try {
            const participantId = req.session.user.user_id;

            const [registrations] = await db.execute(
                `SELECT
                    er.registration_id,
                    er.registration_status,
                    er.registered_at,
                    p.payment_id,
                    p.payment_status,
                    e.event_id,
                    e.title,
                    e.description,
                    e.category,
                    e.venue,
                    e.event_date,
                    e.start_time,
                    e.end_time,
                    e.registration_fee
                 FROM event_registrations er
                 JOIN events e ON er.event_id = e.event_id
                 LEFT JOIN payments p ON p.registration_id = er.registration_id
                 WHERE er.participant_id = ?
                 ORDER BY er.registered_at DESC`,
                [participantId]
            );

            res.json({
                success: true,
                count: registrations.length,
                registrations
            });

        } catch (error) {
            console.error('Error retrieving participant registrations:', error);

            res.status(500).json({
                success: false,
                message: 'Could not retrieve your registrations.'
            });
        }
    }
);

// GET: Retrieve registrations belonging to the logged-in participant
router.get(
    '/my-registrations',
    requireLogin,
    requireRole('participant'),
    async (req, res) => {
        try {
            const participantId = req.session.user.user_id;

            const [registrations] = await db.execute(
                `SELECT
                    er.registration_id,
                    er.registration_status,
                    er.registered_at,
                    e.event_id,
                    e.title,
                    e.description,
                    e.category,
                    e.venue,
                    e.event_date,
                    e.start_time,
                    e.end_time,
                    e.registration_fee
                 FROM event_registrations er
                 JOIN events e ON er.event_id = e.event_id
                 WHERE er.participant_id = ?
                 ORDER BY er.registered_at DESC`,
                [participantId]
            );

            res.json({
                success: true,
                count: registrations.length,
                registrations
            });

        } catch (error) {
            console.error('Error retrieving participant registrations:', error);

            res.status(500).json({
                success: false,
                message: 'Could not retrieve your registrations.'
            });
        }
    }
);

// GET: Retrieve confirmed tickets for the logged-in participant
router.get(
    '/my-tickets',
    requireLogin,
    requireRole('participant'),
    async (req, res) => {
        try {
            const participantId = req.session.user.user_id;

            const [tickets] = await db.execute(
                `SELECT
                    er.registration_id,
                    er.registered_at,
                    e.event_id,
                    e.title,
                    e.description,
                    e.category,
                    e.venue,
                    e.event_date,
                    e.start_time,
                    e.end_time,
                    e.registration_fee
                 FROM event_registrations er
                 JOIN events e ON er.event_id = e.event_id
                 WHERE er.participant_id = ?
                   AND er.registration_status = 'confirmed'
                 ORDER BY e.event_date ASC`,
                [participantId]
            );

            res.json({
                success: true,
                count: tickets.length,
                tickets
            });

        } catch (error) {
            console.error('Error retrieving participant tickets:', error);

            res.status(500).json({
                success: false,
                message: 'Could not retrieve your tickets.'
            });
        }
    }
);

module.exports = router;
