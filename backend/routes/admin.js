
const express = require('express');
const db = require('../db');
const { requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/admin/role-requests
// Only admins can view pending role requests
router.get('/role-requests', requireRole('admin'), async (req, res) => {
    try {
        const [requests] = await db.execute(
            `SELECT
                rr.request_id,
                rr.user_id,
                u.full_name,
                u.email,
                r.role_name AS requested_role,
                rr.status,
                rr.created_at
             FROM role_requests rr
             JOIN users u ON rr.user_id = u.user_id
             JOIN roles r ON rr.requested_role_id = r.role_id
             WHERE rr.status = 'pending'
             ORDER BY rr.created_at ASC`
        );

        res.json(requests);

    } catch (error) {
        console.error('Admin request error:', error.message);
        res.status(500).json({
            message: 'Could not retrieve role requests.'
        });
    }
});

// PUT /api/admin/role-requests/:id/approve
router.put('/role-requests/:id/approve', requireRole('admin'), async (req, res) => {
    const requestId = Number(req.params.id);

    if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ message: 'Invalid request ID.' });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [requests] = await connection.execute(
            `SELECT request_id, user_id, requested_role_id
             FROM role_requests
             WHERE request_id = ? AND status = 'pending'
             FOR UPDATE`,
            [requestId]
        );

        if (requests.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                message: 'Pending request not found.'
            });
        }

        const request = requests[0];

        // Assign the approved role
        await connection.execute(
            `INSERT INTO user_roles (user_id, role_id, assigned_by)
             VALUES (?, ?, ?)`,
            [request.user_id, request.requested_role_id, req.session.user.user_id]
        );

        // Activate the account
        await connection.execute(
            `UPDATE users SET status = 'active' WHERE user_id = ?`,
            [request.user_id]
        );

        // Mark request as approved
        await connection.execute(
            `UPDATE role_requests
             SET status = 'approved',
                 reviewed_by = ?,
                 reviewed_at = CURRENT_TIMESTAMP
             WHERE request_id = ?`,
            [req.session.user.user_id, requestId]
        );

        await connection.commit();

        res.json({ message: 'Role request approved successfully.' });

    } catch (error) {
        if (connection) await connection.rollback();

        console.error('Approval error:', error.message);
        res.status(500).json({ message: 'Could not approve request.' });

    } finally {
        if (connection) connection.release();
    }
});


// PUT /api/admin/role-requests/:id/reject
router.put('/role-requests/:id/reject', requireRole('admin'), async (req, res) => {
    const requestId = Number(req.params.id);

    if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ message: 'Invalid request ID.' });
    }

    try {
        const [result] = await db.execute(
            `UPDATE role_requests
             SET status = 'rejected',
                 reviewed_by = ?,
                 reviewed_at = CURRENT_TIMESTAMP
             WHERE request_id = ? AND status = 'pending'`,
            [req.session.user.user_id, requestId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Pending request not found.'
            });
        }

        res.json({ message: 'Role request rejected.' });

    } catch (error) {
        console.error('Rejection error:', error.message);
        res.status(500).json({ message: 'Could not reject request.' });
    }
});

module.exports = router;
