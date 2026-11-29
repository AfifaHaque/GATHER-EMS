
const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');

// All expense routes require an authenticated organizer
router.use(requireLogin, requireRole('organizer'));

// GET: Financial summary for the organizer's events
router.get('/summary', async (req, res) => {
    try {
        const organizerId = req.session.user.user_id;

        const [events] = await db.query(
            `SELECT
                e.event_id,
                e.title AS event_title,
                e.event_date,
                e.venue,
                e.budget,

                COALESCE(v.rental_price, 0) AS venue_cost,

                COALESCE((
                    SELECT SUM(ee.amount)
                    FROM event_expenses ee
                    WHERE ee.event_id = e.event_id
                ), 0) AS other_expenses,

                COALESCE((
                    SELECT SUM(vp.amount)
                    FROM vendor_payments vp
                    JOIN event_vendors ev
                        ON vp.assignment_id = ev.assignment_id
                    WHERE ev.event_id = e.event_id
                ), 0) AS vendor_costs,

                COALESCE((
                    SELECT SUM(er.ticket_quantity * e.registration_fee)
                    FROM event_registrations er
                    WHERE er.event_id = e.event_id
                    AND EXISTS (
                        SELECT 1
                        FROM payments p
                        WHERE p.registration_id = er.registration_id
                            AND p.payment_status = 'successful'
                    )
                ), 0) AS ticket_revenue,

                COALESCE((
                    SELECT SUM(vp.amount)
                    FROM vendor_payments vp
                    JOIN event_vendors ev
                        ON vp.assignment_id = ev.assignment_id
                    WHERE ev.event_id = e.event_id
                      AND vp.status = 'paid'
                ), 0) AS vendor_paid,

                COALESCE((
                    SELECT SUM(vp.amount)
                    FROM vendor_payments vp
                    JOIN event_vendors ev
                        ON vp.assignment_id = ev.assignment_id
                    WHERE ev.event_id = e.event_id
                      AND vp.status = 'pending'
                ), 0) AS vendor_pending

             FROM events e
             LEFT JOIN venues v
                 ON v.venue_id = CAST(e.venue AS UNSIGNED)
             WHERE e.organizer_id = ?
             ORDER BY e.event_date DESC`,
            [organizerId]
        );

        const [totals] = await db.query(
            `SELECT
                COALESCE(SUM(budget), 0) AS total_budget
             FROM events
             WHERE organizer_id = ?`,
            [organizerId]
        );

        res.json({
            total_budget: totals[0].total_budget,
            events
        });

    } catch (error) {
        console.error('Error fetching financial summary:', error);
        res.status(500).json({
            message: 'Failed to fetch financial summary.'
        });
    }
});

// GET: View expenses belonging to the organizer's events
router.get('/', async (req, res) => {
    try {
        const [expenses] = await db.query(
            `SELECT
                ee.*,
                e.title AS event_title
             FROM event_expenses ee
             JOIN events e ON ee.event_id = e.event_id
             WHERE e.organizer_id = ?
             ORDER BY ee.created_at DESC`,
            [req.session.user.user_id]
        );

        res.json(expenses);
    } catch (error) {
        console.error('Error fetching expenses:', error);
        res.status(500).json({ message: 'Failed to fetch expenses.' });
    }
});

// POST: Add a new expense
router.post('/', async (req, res) => {
    try {
        const {
            event_id,
            expense_name,
            category,
            amount,
            expense_date,
            payment_status,
            notes
        } = req.body;

        if (!event_id || !expense_name || amount === undefined || amount === '') {
            return res.status(400).json({
                message: 'Event, expense name, and amount are required.'
            });
        }

        if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
            return res.status(400).json({
                message: 'Please enter a valid amount greater than zero.'
            });
        }

        const [events] = await db.query(
            `SELECT event_id
             FROM events
             WHERE event_id = ? AND organizer_id = ?`,
            [event_id, req.session.user.user_id]
        );

        if (events.length === 0) {
            return res.status(403).json({
                message: 'You cannot add expenses to this event.'
            });
        }

        const allowedStatuses = ['pending', 'paid'];
        const status = payment_status || 'pending';

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                message: 'Invalid payment status.'
            });
        }

        const [result] = await db.query(
            `INSERT INTO event_expenses
                (event_id, expense_name, category, amount,
                 expense_date, payment_status, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                event_id,
                expense_name.trim(),
                category || 'Other',
                Number(amount),
                expense_date || null,
                status,
                notes || null
            ]
        );

        res.status(201).json({
            message: 'Expense added successfully.',
            expense_id: result.insertId
        });
    } catch (error) {
        console.error('Error adding expense:', error);
        res.status(500).json({ message: 'Failed to add expense.' });
    }
});

// PUT: Update an existing expense
router.put('/:expenseId', async (req, res) => {
    try {
        const { expenseId } = req.params;
        const {
            event_id,
            expense_name,
            category,
            amount,
            expense_date,
            payment_status,
            notes
        } = req.body;

        if (!event_id || !expense_name || amount === undefined || amount === '') {
            return res.status(400).json({
                message: 'Event, expense name, and amount are required.'
            });
        }

        if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
            return res.status(400).json({
                message: 'Please enter a valid amount greater than zero.'
            });
        }

        const allowedStatuses = ['pending', 'paid'];
        const status = payment_status || 'pending';

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                message: 'Invalid payment status.'
            });
        }

        const [events] = await db.query(
            `SELECT event_id
             FROM events
             WHERE event_id = ? AND organizer_id = ?`,
            [event_id, req.session.user.user_id]
        );

        if (events.length === 0) {
            return res.status(403).json({
                message: 'You cannot use this event.'
            });
        }

        const [result] = await db.query(
            `UPDATE event_expenses ee
             JOIN events e ON ee.event_id = e.event_id
             SET
                ee.event_id = ?,
                ee.expense_name = ?,
                ee.category = ?,
                ee.amount = ?,
                ee.expense_date = ?,
                ee.payment_status = ?,
                ee.notes = ?
             WHERE ee.expense_id = ?
               AND e.organizer_id = ?`,
            [
                event_id,
                expense_name.trim(),
                category || 'Other',
                Number(amount),
                expense_date || null,
                status,
                notes || null,
                expenseId,
                req.session.user.user_id
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Expense not found.'
            });
        }

        res.json({ message: 'Expense updated successfully.' });
    } catch (error) {
        console.error('Error updating expense:', error);
        res.status(500).json({ message: 'Failed to update expense.' });
    }
});

// DELETE: Delete an existing expense
router.delete('/:expenseId', async (req, res) => {
    try {
        const [result] = await db.query(
            `DELETE ee
             FROM event_expenses ee
             JOIN events e ON ee.event_id = e.event_id
             WHERE ee.expense_id = ?
               AND e.organizer_id = ?`,
            [req.params.expenseId, req.session.user.user_id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Expense not found.'
            });
        }

        res.json({ message: 'Expense deleted successfully.' });
    } catch (error) {
        console.error('Error deleting expense:', error);
        res.status(500).json({ message: 'Failed to delete expense.' });
    }
});

module.exports = router;
