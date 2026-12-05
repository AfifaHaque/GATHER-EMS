
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const db = require('./db');
const path = require('path');


// Middleware
const app = express();
app.set('trust proxy', 1);

app.use(cors({
    origin: [
        'http://localhost:5500',
        'http://127.0.0.1:5500',
        'https://gatherems.com',
        'https://www.gatherems.com'
    ],
    credentials: true
}));

app.use(express.json());

// MySQL session store
const sessionStore = new MySQLStore({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME
});

// Session configuration
app.use(session({
    key: 'gather.sid',
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000
    }
}));
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const eventRoutes = require('./routes/events');
const paymentRoutes = require('./routes/payments');
const venueRoutes = require('./routes/venues');
const vendorRoutes = require('./routes/vendors');
const assignmentRoutes = require('./routes/assignments');
const expenseRoutes = require('./routes/expenses');
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/venues', venueRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/expenses', expenseRoutes);
// Serve the frontend
app.use(express.static('/home/supplyhousebd/gatherems.com'));
// Check whether the API is running
app.get('/api/health', (req, res) => {
    res.json({
        status: 'API is running'
    });
});

// Test the MySQL connection
app.get('/api/db-test', async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT DATABASE() AS databaseName, VERSION() AS serverVersion'
        );

        res.json({
            message: 'Database connected successfully!',
            database: rows[0].databaseName,
            server: rows[0].serverVersion
        });

    } catch (error) {
        console.error('Database error:', error.message);

        res.status(500).json({
            message: 'Database connection failed.'
        });
    }
});

// Start server
const PORT = process.env.PORT || 5000;

async function startServer() {
    try {
        await db.query('SELECT 1');

        console.log('MySQL connection successful!');

        app.listen(PORT, () => {
            console.log(`Gather API running at http://localhost:${PORT}`);
        });

    } catch (error) {
        console.error('Could not connect to MySQL:', error.message);
        process.exit(1);
    }
}

startServer();
