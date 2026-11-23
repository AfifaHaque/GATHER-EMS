const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');

function validId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

// ==========================================
// ORGANIZER: VIEW SERVICE ASSIGNMENTS
// ==========================================
router.get(
    '/organizer',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const [assignments] = await db.execute(
                `SELECT
                    ev.assignment_id,
                    ev.event_id,
                    e.title AS event_title,
                    e.event_date,
                    ev.vendor_id,
                    v.vendor_name,
                    v.email AS vendor_email,
                    v.phone AS vendor_phone,
                    ev.service_id,
                    vs.service_name,
                    ev.agreed_price,
                    ev.status,
                    ev.notes,
                    ev.created_at,
                    ev.updated_at
                 FROM event_vendors ev
                 INNER JOIN events e ON e.event_id = ev.event_id
                 INNER JOIN vendors v ON v.vendor_id = ev.vendor_id
                 LEFT JOIN vendor_services vs ON vs.service_id = ev.service_id
                 WHERE e.organizer_id = ?
                 ORDER BY ev.created_at DESC`,
                [req.session.user.user_id]
            );

            res.json({ success: true, assignments });
        } catch (error) {
            console.error('Error retrieving organizer assignments:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve service assignments.'
            });
        }
    }
);


// ==========================================
// ORGANIZER: REQUEST ONE OR MORE SERVICES
// Body: { event_id, items: [{ vendor_id, service_id,
//         agreed_price?, notes? }] }
// ==========================================
router.post(
    '/',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        const eventId = validId(req.body.event_id);
        const items = req.body.items;

        if (!eventId) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid event.'
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Select at least one vendor service.'
            });
        }

        if (items.length > 50) {
            return res.status(400).json({
                success: false,
                message: 'You can request up to 50 services at a time.'
            });
        }

        const normalizedItems = [];
        const seen = new Set();

        for (const item of items) {
            const vendorId = validId(item.vendor_id);
            const serviceId = validId(item.service_id);
            const key = `${vendorId}:${serviceId}`;

            if (!vendorId || !serviceId || seen.has(key)) {
                return res.status(400).json({
                    success: false,
                    message: 'Each selected service must have a valid vendor and service, without duplicates.'
                });
            }

            seen.add(key);

            const agreedPrice =
                item.agreed_price === undefined ||
                item.agreed_price === null ||
                item.agreed_price === ''
                    ? null
                    : Number(item.agreed_price);

            if (
                agreedPrice !== null &&
                (!Number.isFinite(agreedPrice) || agreedPrice < 0)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Agreed prices must be zero or greater.'
                });
            }

            normalizedItems.push({
                vendorId,
                serviceId,
                agreedPrice,
                notes: typeof item.notes === 'string'
                    ? item.notes.trim()
                    : null
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Ensure the event belongs to this organizer and is not cancelled.
            const [events] = await connection.execute(
                `SELECT event_id
                 FROM events
                 WHERE event_id = ?
                   AND organizer_id = ?
                   AND status <> 'cancelled'
                 FOR UPDATE`,
                [eventId, req.session.user.user_id]
            );

            if (events.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'Event not found, cancelled, or not owned by your account.'
                });
            }

            const createdAssignments = [];

            for (const item of normalizedItems) {
                // Confirm that this service belongs to the selected vendor.
                const [services] = await connection.execute(
                    `SELECT service_id, vendor_id, min_price
                     FROM vendor_services
                     WHERE service_id = ? AND vendor_id = ?`,
                    [item.serviceId, item.vendorId]
                );

                if (services.length === 0) {
                    await connection.rollback();
                    return res.status(400).json({
                        success: false,
                        message: `Service ${item.serviceId} does not belong to vendor ${item.vendorId}, or no longer exists.`
                    });
                }

                const agreedPrice = item.agreedPrice === null
                    ? Number(services[0].min_price)
                    : item.agreedPrice;

                const [result] = await connection.execute(
                    `INSERT INTO event_vendors
                        (event_id, vendor_id, service_id,
                         agreed_price, status, notes)
                     VALUES (?, ?, ?, ?, 'requested', ?)`,
                    [
                        eventId,
                        item.vendorId,
                        item.serviceId,
                        agreedPrice,
                        item.notes
                    ]
                );

                createdAssignments.push(result.insertId);
            }

            await connection.commit();

            res.status(201).json({
                success: true,
                message: `${createdAssignments.length} service request(s) sent successfully.`,
                assignment_ids: createdAssignments
            });
        } catch (error) {
            if (connection) await connection.rollback();

            if (error.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({
                    success: false,
                    message: 'One or more selected services have already been requested for this event.'
                });
            }

            console.error('Error creating service requests:', error);
            res.status(500).json({
                success: false,
                message: 'Could not send the service requests.'
            });
        } finally {
            if (connection) connection.release();
        }
    }
);


// ==========================================
// VENDOR: VIEW REQUESTS AND ASSIGNMENTS
// ==========================================
router.get(
    '/vendor',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const [profiles] = await db.execute(
                'SELECT vendor_id FROM vendors WHERE user_id = ?',
                [req.session.user.user_id]
            );

            if (profiles.length === 0) {
                return res.json({ success: true, assignments: [] });
            }

            const [assignments] = await db.execute(
                `SELECT
                    ev.assignment_id,
                    ev.event_id,
                    e.title AS event_title,
                    e.event_date,
                    e.venue,
                    ev.vendor_id,
                    ev.service_id,
                    vs.service_name,
                    ev.agreed_price,
                    ev.status,
                    ev.notes,
                    ev.created_at,
                    ev.updated_at,
                    u.full_name AS organizer_name
                 FROM event_vendors ev
                 INNER JOIN events e ON e.event_id = ev.event_id
                 INNER JOIN users u ON u.user_id = e.organizer_id
                 LEFT JOIN vendor_services vs ON vs.service_id = ev.service_id
                 WHERE ev.vendor_id = ?
                 ORDER BY
                    CASE ev.status
                        WHEN 'requested' THEN 1
                        WHEN 'confirmed' THEN 2
                        WHEN 'declined' THEN 3
                        WHEN 'in_progress' THEN 4
                        WHEN 'completed' THEN 5
                        ELSE 6
                    END,
                    ev.created_at DESC`,
                [profiles[0].vendor_id]
            );

            res.json({ success: true, assignments });
        } catch (error) {
            console.error('Error retrieving vendor assignments:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve your assignments.'
            });
        }
    }
);


// ==========================================
// VENDOR: CONFIRM A REQUEST
// ==========================================

// ==========================================
// VENDOR: CONFIRM A REQUEST AND CREATE PAYMENT
// ==========================================
router.patch(
    '/:assignmentId/confirm',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        const assignmentId = validId(req.params.assignmentId);

        if (!assignmentId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid assignment ID.'
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Find the vendor profile belonging to this user.
            const [profiles] = await connection.execute(
                'SELECT vendor_id FROM vendors WHERE user_id = ?',
                [req.session.user.user_id]
            );

            if (profiles.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'Vendor profile not found.'
                });
            }

            const vendorId = profiles[0].vendor_id;

            // Lock the requested assignment.
            const [assignments] = await connection.execute(
                `SELECT assignment_id, agreed_price
                 FROM event_vendors
                 WHERE assignment_id = ?
                   AND vendor_id = ?
                   AND status = 'requested'
                 FOR UPDATE`,
                [assignmentId, vendorId]
            );

            if (assignments.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'Requested assignment not found, or it has already been responded to.'
                });
            }

            const agreedPrice = Number(assignments[0].agreed_price || 0);

            // Confirm the assignment.
            await connection.execute(
                `UPDATE event_vendors
                 SET status = 'confirmed'
                 WHERE assignment_id = ?`,
                [assignmentId]
            );

            // Create its payment record.
            await connection.execute(
                `INSERT INTO vendor_payments
                    (assignment_id, amount, status)
                 VALUES (?, ?, 'pending')`,
                [assignmentId, agreedPrice]
            );

            // Save both changes together.
            await connection.commit();

            res.json({
                success: true,
                message: 'Assignment confirmed. A pending payment has been created.'
            });

        } catch (error) {
            if (connection) await connection.rollback();

            console.error('Error confirming service request:', error);

            res.status(500).json({
                success: false,
                message: 'Could not confirm this service request.'
            });

        } finally {
            if (connection) connection.release();
        }
    }
);



// ==========================================
// VENDOR: DECLINE A REQUEST
// ==========================================
router.patch(
    '/:assignmentId/decline',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        const assignmentId = validId(req.params.assignmentId);

        if (!assignmentId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid assignment ID.'
            });
        }

        try {
            const [profiles] = await db.execute(
                'SELECT vendor_id FROM vendors WHERE user_id = ?',
                [req.session.user.user_id]
            );

            if (profiles.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Vendor profile not found.'
                });
            }

            const [result] = await db.execute(
                `UPDATE event_vendors
                 SET status = 'declined'
                 WHERE assignment_id = ?
                   AND vendor_id = ?
                   AND status = 'requested'`,
                [assignmentId, profiles[0].vendor_id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Requested assignment not found, or it has already been responded to.'
                });
            }

            res.json({
                success: true,
                message: 'Service request declined.'
            });
        } catch (error) {
            console.error('Error declining service request:', error);
            res.status(500).json({
                success: false,
                message: 'Could not decline this service request.'
            });
        }
    }
);
// ==========================================
// VENDOR: VIEW OWN PAYMENTS
// ==========================================
router.get(
    '/payments/vendor',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const [payments] = await db.execute(
                `SELECT
                    vp.payment_id,
                    vp.assignment_id,
                    vp.amount,
                    vp.status,
                    vp.paid_at,
                    vp.created_at,
                    e.title AS event_title,
                    e.event_date,
                    vs.service_name
                 FROM vendor_payments vp
                 INNER JOIN event_vendors ev
                    ON ev.assignment_id = vp.assignment_id
                 INNER JOIN vendors v
                    ON v.vendor_id = ev.vendor_id
                 INNER JOIN events e
                    ON e.event_id = ev.event_id
                 LEFT JOIN vendor_services vs
                    ON vs.service_id = ev.service_id
                 WHERE v.user_id = ?
                 ORDER BY vp.created_at DESC`,
                [req.session.user.user_id]
            );

            res.json({ success: true, payments });

        } catch (error) {
            console.error('Error retrieving vendor payments:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve your payments.'
            });
        }
    }
);


// ==========================================
// VENDOR: MARK OWN PAYMENT AS PAID
// ==========================================
router.patch(
    '/payments/:paymentId/mark-paid',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        const paymentId = validId(req.params.paymentId);

        if (!paymentId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid payment ID.'
            });
        }

        try {
            const [result] = await db.execute(
                `UPDATE vendor_payments vp
                 INNER JOIN event_vendors ev
                    ON ev.assignment_id = vp.assignment_id
                 INNER JOIN vendors v
                    ON v.vendor_id = ev.vendor_id
                 SET
                    vp.status = 'paid',
                    vp.paid_at = CURRENT_TIMESTAMP
                 WHERE vp.payment_id = ?
                   AND v.user_id = ?
                   AND vp.status = 'pending'`,
                [paymentId, req.session.user.user_id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Pending payment not found, or it has already been marked as paid.'
                });
            }

            res.json({
                success: true,
                message: 'Payment marked as paid successfully.'
            });

        } catch (error) {
            console.error('Error updating vendor payment:', error);
            res.status(500).json({
                success: false,
                message: 'Could not update this payment.'
            });
        }
    }
);

// ==========================================
// ORGANIZER: VIEW OWN EVENT PAYMENTS
// ==========================================
router.get(
    '/payments/organizer',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const [payments] = await db.execute(
                `SELECT
                    vp.payment_id,
                    vp.assignment_id,
                    vp.amount,
                    vp.status,
                    vp.paid_at,
                    vp.created_at,
                    e.event_id,
                    e.title AS event_title,
                    e.event_date,
                    v.vendor_name,
                    vs.service_name
                 FROM vendor_payments vp
                 INNER JOIN event_vendors ev
                    ON ev.assignment_id = vp.assignment_id
                 INNER JOIN events e
                    ON e.event_id = ev.event_id
                 INNER JOIN vendors v
                    ON v.vendor_id = ev.vendor_id
                 LEFT JOIN vendor_services vs
                    ON vs.service_id = ev.service_id
                 WHERE e.organizer_id = ?
                 ORDER BY vp.created_at DESC`,
                [req.session.user.user_id]
            );

            res.json({ success: true, payments });

        } catch (error) {
            console.error('Error retrieving organizer payments:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve event payments.'
            });
        }
    }
);

module.exports = router;
