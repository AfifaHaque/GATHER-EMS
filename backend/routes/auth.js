
const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');

const router = express.Router();

// POST /api/auth/register
router.post('/register', async (req, res) => {
    const { full_name, email, password, role } = req.body;

    // 1. Validate required fields
    if (!full_name || !email || !password || !role) {
        return res.status(400).json({
            message: 'Please provide your name, email, password, and role.'
        });
    }

    const allowedRoles = ['participant', 'organizer', 'vendor'];

    if (!allowedRoles.includes(role)) {
        return res.status(400).json({
            message: 'Invalid registration role.'
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            message: 'Password must be at least 8 characters long.'
        });
    }

    const cleanName = full_name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
            message: 'Please provide a valid name and email address.'
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // 2. Find the requested role
        const [roleRows] = await connection.execute(
            'SELECT role_id FROM roles WHERE role_name = ?',
            [role]
        );

        if (roleRows.length === 0) {
            await connection.rollback();
            return res.status(500).json({
                message: 'Registration role is not configured.'
            });
        }

        const roleId = roleRows[0].role_id;

        // 3. Hash the password before storing it
        const passwordHash = await bcrypt.hash(password, 12);

        // 4. Create the user
        const userStatus = role === 'participant' ? 'active' : 'pending';

        const [userResult] = await connection.execute(
            `INSERT INTO users
             (full_name, email, password_hash, status)
             VALUES (?, ?, ?, ?)`,
            [cleanName, cleanEmail, passwordHash, userStatus]
        );

        const userId = userResult.insertId;

        // 5. Participants get their role immediately.
        // Organizers and vendors must wait for approval.
        if (role === 'participant') {
            await connection.execute(
                `INSERT INTO user_roles (user_id, role_id)
                 VALUES (?, ?)`,
                [userId, roleId]
            );
        } else {
            await connection.execute(
                `INSERT INTO role_requests (user_id, requested_role_id)
                 VALUES (?, ?)`,
                [userId, roleId]
            );
        }

        await connection.commit();

        return res.status(201).json({
            message: role === 'participant'
                ? 'Registration successful. You can now log in.'
                : 'Registration submitted. Please wait for admin approval.',
            user: {
                user_id: userId,
                full_name: cleanName,
                email: cleanEmail,
                status: userStatus,
                requested_role: role
            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                message: 'An account with this email already exists.'
            });
        }

        console.error('Registration error:', error.message);

        return res.status(500).json({
            message: 'Registration failed. Please try again.'
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});
// POST /api/auth/login
router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            message: 'Email and password are required.'
        });
    }

    try {
        const cleanEmail = email.trim().toLowerCase();

        // Find user
        const [users] = await db.execute(
            `SELECT user_id, full_name, email, password_hash, status
             FROM users
             WHERE email = ?`,
            [cleanEmail]
        );

        if (users.length === 0) {
            return res.status(401).json({
                message: 'Invalid email or password.'
            });
        }

        const user = users[0];

        // Check password
        const passwordMatches = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatches) {
            return res.status(401).json({
                message: 'Invalid email or password.'
            });
        }

        // Only active accounts can log in
        if (user.status !== 'active') {
            return res.status(403).json({
                message: 'Your account is pending approval or suspended.'
            });
        }

        // Get assigned roles
        const [roles] = await db.execute(
            `SELECT r.role_name
             FROM user_roles ur
             JOIN roles r ON ur.role_id = r.role_id
             WHERE ur.user_id = ?`,
            [user.user_id]
        );

        if (roles.length === 0) {
            return res.status(403).json({
                message: 'No active role is assigned to this account.'
            });
        }

        // Regenerate session to prevent session fixation
        req.session.regenerate((error) => {
            if (error) {
                console.error('Session error:', error);
                return res.status(500).json({
                    message: 'Could not create login session.'
                });
            }

            req.session.user = {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                roles: roles.map(role => role.role_name)
            };

            req.session.save((saveError) => {
                if (saveError) {
                    console.error('Session save error:', saveError);
                    return res.status(500).json({
                        message: 'Could not save login session.'
                    });
                }

                return res.json({
                    message: 'Login successful!',
                    user: req.session.user
                });
            });
        });

    } catch (error) {
        console.error('Login error:', error.message);
        res.status(500).json({
            message: 'Login failed. Please try again.'
        });
    }
});


// POST /api/auth/logout
router.post('/logout', (req, res) => {
    req.session.destroy((error) => {
        if (error) {
            return res.status(500).json({
                message: 'Could not log out.'
            });
        }

        res.clearCookie('gather.sid');

        res.json({
            message: 'Logged out successfully.'
        });
    });
});

// GET /api/auth/me
router.get('/me', (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({
            authenticated: false,
            message: 'Not logged in.'
        });
    }

    res.json({
        authenticated: true,
        user: req.session.user
    });
});
module.exports = router;
