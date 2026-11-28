
const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');

// All participant payment routes require login
router.use(requireLogin, requireRole('participant'));

// POST: Complete a simulated participant payment
router.post('/simulate/:paymentId', async (req, res) => {
    let connection;

    try {
        const paymentId = Number(req.params.paymentId);
        const participantId = req.session.user.user_id;
        const { payment_method, outcome } = req.body;

        if (!Number.isInteger(paymentId) || paymentId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid payment ID.'
            });
        }

        if (!['bkash', 'nagad', 'card'].includes(payment_method)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid payment method.'
            });
        }

        if (!['success', 'failure'].includes(outcome)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid simulated payment outcome.'
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [payments] = await connection.execute(
            `SELECT
                p.payment_id,
                p.registration_id,
                p.amount,
                p.payment_status,
                er.registration_status
             FROM payments p
             JOIN event_registrations er
                ON p.registration_id = er.registration_id
             WHERE p.payment_id = ?
               AND er.participant_id = ?
             FOR UPDATE`,
            [paymentId, participantId]
        );

        if (payments.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Payment not found.'
            });
        }

        const payment = payments[0];

        if (
            payment.payment_status === 'successful' ||
            payment.registration_status === 'confirmed'
        ) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: 'This registration has already been confirmed.'
            });
        }

        if (
            payment.payment_status !== 'pending' &&
            payment.payment_status !== 'failed'
        ) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: 'This payment cannot be processed.'
            });
        }

        const paymentStatus = outcome === 'success'
            ? 'successful'
            : 'failed';

        const transactionReference =
            `SIM-${Date.now()}-${paymentId}`;

        await connection.execute(
            `UPDATE payments
             SET payment_method = ?,
                 payment_status = ?,
                 transaction_reference = ?,
                 paid_at = ${outcome === 'success' ? 'NOW()' : 'NULL'}
             WHERE payment_id = ?`,
            [
                payment_method,
                paymentStatus,
                transactionReference,
                paymentId
            ]
        );

        if (outcome === 'success') {
            await connection.execute(
                `UPDATE event_registrations
                 SET registration_status = 'confirmed'
                 WHERE registration_id = ?`,
                [payment.registration_id]
            );
        }

        await connection.commit();

        res.json({
            success: true,
            payment_status: paymentStatus,
            registration_status: outcome === 'success'
                ? 'confirmed'
                : 'pending_payment',
            transaction_reference: transactionReference,
            message: outcome === 'success'
                ? 'Simulated payment successful! Your registration is confirmed.'
                : 'Simulated payment failed. You can try again.'
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error('Simulated payment error:', error);

        res.status(500).json({
            success: false,
            message: 'Could not process the payment.'
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

module.exports = router;
