
const express = require('express');
const router = express.Router();

const db = require('../db');
const { requireLogin, requireRole } = require('../middleware/authMiddleware');

// Helper: get the logged-in vendor's profile
async function getVendorProfile(userId) {
    const [rows] = await db.execute(
        'SELECT * FROM vendors WHERE user_id = ?',
        [userId]
    );

    return rows[0] || null;
}

// Helper: validate service prices
function validPrices(minPrice, maxPrice) {
    const min = Number(minPrice);
    const max = Number(maxPrice);

    return (
        minPrice !== undefined &&
        maxPrice !== undefined &&
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        min >= 0 &&
        max >= min
    );
}


// ==========================================
// VENDOR ROUTES
// ==========================================

// GET: Retrieve the logged-in vendor's profile
router.get(
    '/me',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const profile = await getVendorProfile(
                req.session.user.user_id
            );

            if (!profile) {
                return res.json({
                    success: true,
                    profile: null,
                    services: []
                });
            }

            const [services] = await db.execute(
                `SELECT service_id, service_name, description,
                        min_price, max_price
                 FROM vendor_services
                 WHERE vendor_id = ?
                 ORDER BY service_id DESC`,
                [profile.vendor_id]
            );

            res.json({
                success: true,
                profile,
                services
            });

        } catch (error) {
            console.error('Error retrieving vendor profile:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve vendor profile.'
            });
        }
    }
);


// CREATE OR UPDATE: Vendor business profile
router.put(
    '/me',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const userId = req.session.user.user_id;

            const {
                vendor_name,
                contact_person,
                email,
                phone,
                address
            } = req.body;

            if (!vendor_name || !vendor_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Business name is required.'
                });
            }

            await db.execute(
                `INSERT INTO vendors
                    (user_id, vendor_name, contact_person,
                     email, phone, address)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    vendor_name = VALUES(vendor_name),
                    contact_person = VALUES(contact_person),
                    email = VALUES(email),
                    phone = VALUES(phone),
                    address = VALUES(address)`,
                [
                    userId,
                    vendor_name.trim(),
                    contact_person?.trim() || null,
                    email?.trim() || req.session.user.email,
                    phone?.trim() || null,
                    address?.trim() || null
                ]
            );

            const profile = await getVendorProfile(userId);

            res.json({
                success: true,
                message: 'Business profile saved successfully.',
                profile
            });

        } catch (error) {
            console.error('Error saving vendor profile:', error);
            res.status(500).json({
                success: false,
                message: 'Could not save vendor profile.'
            });
        }
    }
);


// POST: Add a service to the vendor's profile
router.post(
    '/me/services',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const userId = req.session.user.user_id;

            const {
                service_name,
                description,
                min_price,
                max_price
            } = req.body;

            if (!service_name || !service_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Service name is required.'
                });
            }

            if (!validPrices(min_price, max_price)) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a valid price range.'
                });
            }

            const profile = await getVendorProfile(userId);

            if (!profile) {
                return res.status(400).json({
                    success: false,
                    message: 'Please create your business profile first.'
                });
            }

            const [result] = await db.execute(
                `INSERT INTO vendor_services
                    (vendor_id, service_name, description,
                     min_price, max_price)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    profile.vendor_id,
                    service_name.trim(),
                    description?.trim() || null,
                    Number(min_price),
                    Number(max_price)
                ]
            );

            res.status(201).json({
                success: true,
                message: 'Service added successfully.',
                service_id: result.insertId
            });

        } catch (error) {
            console.error('Error adding vendor service:', error);
            res.status(500).json({
                success: false,
                message: 'Could not add service.'
            });
        }
    }
);


// PUT: Update one of the vendor's services
router.put(
    '/me/services/:serviceId',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const userId = req.session.user.user_id;
            const serviceId = Number(req.params.serviceId);

            if (!Number.isInteger(serviceId) || serviceId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid service ID.'
                });
            }

            const {
                service_name,
                description,
                min_price,
                max_price
            } = req.body;

            if (!service_name || !service_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Service name is required.'
                });
            }

            if (!validPrices(min_price, max_price)) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a valid price range.'
                });
            }

            const profile = await getVendorProfile(userId);

            if (!profile) {
                return res.status(404).json({
                    success: false,
                    message: 'Vendor profile not found.'
                });
            }

            const [result] = await db.execute(
                `UPDATE vendor_services
                 SET service_name = ?, description = ?,
                     min_price = ?, max_price = ?
                 WHERE service_id = ? AND vendor_id = ?`,
                [
                    service_name.trim(),
                    description?.trim() || null,
                    Number(min_price),
                    Number(max_price),
                    serviceId,
                    profile.vendor_id
                ]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Service not found.'
                });
            }

            res.json({
                success: true,
                message: 'Service updated successfully.'
            });

        } catch (error) {
            console.error('Error updating vendor service:', error);
            res.status(500).json({
                success: false,
                message: 'Could not update service.'
            });
        }
    }
);


// DELETE: Remove one of the vendor's services
router.delete(
    '/me/services/:serviceId',
    requireLogin,
    requireRole('vendor'),
    async (req, res) => {
        try {
            const userId = req.session.user.user_id;
            const serviceId = Number(req.params.serviceId);

            if (!Number.isInteger(serviceId) || serviceId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid service ID.'
                });
            }

            const profile = await getVendorProfile(userId);

            if (!profile) {
                return res.status(404).json({
                    success: false,
                    message: 'Vendor profile not found.'
                });
            }

            const [result] = await db.execute(
                `DELETE FROM vendor_services
                 WHERE service_id = ? AND vendor_id = ?`,
                [serviceId, profile.vendor_id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Service not found.'
                });
            }

            res.json({
                success: true,
                message: 'Service deleted successfully.'
            });

        } catch (error) {
            console.error('Error deleting vendor service:', error);
            res.status(500).json({
                success: false,
                message: 'Could not delete service.'
            });
        }
    }
);


// ==========================================
// ORGANIZER ROUTES
// ==========================================

// GET: Browse registered vendor profiles and their services
router.get(
    '/',
    requireLogin,
    requireRole('organizer'),
    async (req, res) => {
        try {
            const [vendors] = await db.execute(
                `SELECT
                    v.vendor_id,
                    v.user_id,
                    v.vendor_name,
                    v.contact_person,
                    v.email,
                    v.phone,
                    v.address,
                    u.full_name AS account_name
                 FROM vendors v
                 INNER JOIN users u
                    ON v.user_id = u.user_id
                 INNER JOIN user_roles ur
                    ON u.user_id = ur.user_id
                 INNER JOIN roles r
                    ON ur.role_id = r.role_id
                 WHERE r.role_name = 'vendor'
                 ORDER BY v.vendor_name ASC`
            );

            if (vendors.length === 0) {
                return res.json({
                    success: true,
                    vendors: []
                });
            }

            const vendorIds = vendors.map(v => v.vendor_id);
            const placeholders = vendorIds.map(() => '?').join(',');

            const [services] = await db.execute(
                `SELECT service_id, vendor_id, service_name,
                        description, min_price, max_price
                 FROM vendor_services
                 WHERE vendor_id IN (${placeholders})
                 ORDER BY service_name ASC`,
                vendorIds
            );

            const vendorsWithServices = vendors.map(vendor => ({
                ...vendor,
                services: services.filter(
                    service => service.vendor_id === vendor.vendor_id
                )
            }));

            res.json({
                success: true,
                vendors: vendorsWithServices
            });

        } catch (error) {
            console.error('Error fetching vendor directory:', error);
            res.status(500).json({
                success: false,
                message: 'Could not retrieve vendors.'
            });
        }
    }
);

module.exports = router;
