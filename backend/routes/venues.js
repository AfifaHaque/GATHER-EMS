
const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');

// GET: Retrieve all venues
router.get('/', requireLogin, requireRole('organizer'), async (req, res) => {
    try {
        const [venues] = await db.execute(
            `SELECT * FROM venues ORDER BY created_at DESC`
        );

        res.json({
            success: true,
            venues
        });
    } catch (error) {
        console.error('Error fetching venues:', error);
        res.status(500).json({
            success: false,
            message: 'Could not retrieve venues.'
        });
    }
});

// POST: Add a venue
router.post('/', requireLogin, requireRole('organizer'), async (req, res) => {
    try {
        const {
            venue_name,
            address,
            capacity,
            rental_price,
            contact_person,
            phone,
            description
        } = req.body;

        if (!venue_name || !venue_name.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Venue name is required.'
            });
        }

        const [result] = await db.execute(
            `INSERT INTO venues
            (venue_name, address, capacity, rental_price,
             contact_person, phone, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                venue_name.trim(),
                address || null,
                capacity || null,
                rental_price || 0,
                contact_person || null,
                phone || null,
                description || null
            ]
        );

        res.status(201).json({
            success: true,
            message: 'Venue added successfully.',
            venue_id: result.insertId
        });
    } catch (error) {
        console.error('Error adding venue:', error);
        res.status(500).json({
            success: false,
            message: 'Could not add venue.'
        });
    }
});

// PUT: Update a venue
router.put('/:venueId', requireLogin, requireRole('organizer'), async (req, res) => {
    try {
        const venueId = Number(req.params.venueId);

        if (!Number.isInteger(venueId) || venueId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid venue ID.'
            });
        }

        const {
            venue_name,
            address,
            capacity,
            rental_price,
            contact_person,
            phone,
            description,
            status
        } = req.body;

        if (!venue_name || !venue_name.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Venue name is required.'
            });
        }

        const [result] = await db.execute(
            `UPDATE venues
             SET venue_name = ?, address = ?, capacity = ?,
                 rental_price = ?, contact_person = ?, phone = ?,
                 description = ?, status = ?
             WHERE venue_id = ?`,
            [
                venue_name.trim(),
                address || null,
                capacity || null,
                rental_price || 0,
                contact_person || null,
                phone || null,
                description || null,
                status === 'unavailable' ? 'unavailable' : 'available',
                venueId
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Venue not found.'
            });
        }

        res.json({
            success: true,
            message: 'Venue updated successfully.'
        });
    } catch (error) {
        console.error('Error updating venue:', error);
        res.status(500).json({
            success: false,
            message: 'Could not update venue.'
        });
    }
});

// DELETE: Remove a venue
router.delete('/:venueId', requireLogin, requireRole('organizer'), async (req, res) => {
    try {
        const venueId = Number(req.params.venueId);

        if (!Number.isInteger(venueId) || venueId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid venue ID.'
            });
        }

        const [result] = await db.execute(
            `DELETE FROM venues WHERE venue_id = ?`,
            [venueId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Venue not found.'
            });
        }

        res.json({
            success: true,
            message: 'Venue deleted successfully.'
        });
    } catch (error) {
        console.error('Error deleting venue:', error);
        res.status(500).json({
            success: false,
            message: 'Could not delete venue.'
        });
    }
});

module.exports = router;
