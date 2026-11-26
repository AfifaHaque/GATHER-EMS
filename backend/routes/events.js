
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
module.exports = router;
