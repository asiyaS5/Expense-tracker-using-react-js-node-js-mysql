const express = require('express');
const path = require('path');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const cors = require('cors');
const bcrypt = require('bcrypt');

const app = express();
const port = 3000;

// Middleware
const corsOptions = {
  origin: 'http://localhost:3000', // 🔁 Or wherever your frontend is served from
  credentials: true
};

app.use(cors(corsOptions));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// MySQL connection
const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: '123456789', // Update if needed
  database: 'expresso'
});

//aa
const session = require('express-session');

app.use(session({
  secret: 'your_secret_key',
  resave: false,
  saveUninitialized: false,
}));


db.connect((err) => {
  if (err) {
    console.error('MySQL connection error:', err.message);
    return;
  }
  console.log('Connected to MySQL database.');
});

// Homepage
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'hp.html'));
});

// ==================== AUTH ROUTES ====================

// Login
app.post('/login', (req, res) => {
  const { username, password } = req.body;
  const sql = 'SELECT * FROM users WHERE username = ?';

  db.query(sql, [username], async (err, results) => {
    if (err || results.length === 0) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const user = results[0];

    // Check if user is disabled
    if (user.status === 'disabled') {
      return res.status(403).json({ message: 'Account disabled. Contact admin.' });
    }

    const match = await bcrypt.compare(password, user.password);

    if (match) {
      res.status(200).json({ message: 'Login successful', user });
    } else {
      res.status(401).json({ message: 'Incorrect password' });
    }
  });
});


// Signup
app.post('/signup', async (req, res) => {
  const { name, email, username, password } = req.body;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const checkQuery = 'SELECT * FROM users WHERE username = ? OR email = ?';

    db.query(checkQuery, [username, email], (err, results) => {
      if (err) return res.status(500).json({ message: 'Database error' });
      if (results.length > 0) {
        return res.status(409).json({ message: 'Username or email already exists' });
      }

      const insertQuery = 'INSERT INTO users (name, email, username, password) VALUES (?, ?, ?, ?)';
      db.query(insertQuery, [name, email, username, hashedPassword], (err) => {
        if (err) return res.status(500).json({ message: 'Signup failed', error: err });
        res.status(200).json({ message: 'User registered successfully' });
      });
    });
  } catch (err) {
    res.status(500).json({ message: 'Error during signup', error: err.message });
  }
});

// ==================== EXPENSE ROUTES ====================

// Add expense
app.post('/add-expense', (req, res) => {
  const { user_id, name, amount, category, date } = req.body;

  if (!user_id || !name || !amount || !category || !date) {
    return res.status(400).json({ message: 'All fields are required including user_id' });
  }

  const sql = 'INSERT INTO expenses (user_id, name, amount, category, date) VALUES (?, ?, ?, ?, ?)';
  db.query(sql, [user_id, name, amount, category, date], (err, result) => {
    if (err) {
      console.error('Error inserting expense:', err.message);
      return res.status(500).json({ message: 'Database error' });
    }

    res.status(200).json({ message: 'Expense added successfully', expenseId: result.insertId });
  });
});

// Get all expenses for a user
app.get('/expenses/:user_id', (req, res) => {
  const { user_id } = req.params;
  const sql = 'SELECT * FROM expenses WHERE user_id = ? ORDER BY date ASC';
  db.query(sql, [user_id], (err, results) => {
    if (err) {
      console.error('Error fetching expenses:', err.message);
      return res.status(500).json({ message: 'Database error' });
    }
    res.status(200).json(results);
  });
});

// Delete expense (optional if using)
// Delete Expense by ID
app.delete("/delete-expense/:id", (req, res) => {
  const expenseId = req.params.id;

  const sql = "DELETE FROM expenses WHERE id = ?";
  db.query(sql, [expenseId], (err, result) => {
    if (err) {
      console.error("Error deleting expense:", err);
      return res.status(500).json({ message: "Failed to delete expense" });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Expense not found" });
    }

    res.json({ message: "Expense deleted successfully" });
  });
});


// ==================== CHART DATA ROUTES ====================

// Total expenses (not used in visual.html, but useful)
app.get('/expenses/total/:user_id', (req, res) => {
  const { user_id } = req.params;
  const sql = 'SELECT SUM(amount) as total FROM expenses WHERE user_id = ?';
  db.query(sql, [user_id], (err, results) => {
    if (err) {
      console.error('Error calculating total expenses:', err.message);
      return res.status(500).json({ message: 'Database error' });
    }
    res.status(200).json({ total: results[0].total || 0 });
  });
});

// Category-wise summary per user
app.get('/api/chart/category-summary/:user_id', (req, res) => {
  const { user_id } = req.params;
  const sql = 'SELECT category, SUM(amount) AS total FROM expenses WHERE user_id = ? GROUP BY category';
  db.query(sql, [user_id], (err, results) => {
    if (err) {
      console.error('Chart API error:', err);
      return res.status(500).json({ message: 'Database error', error: err.message });
    }
    res.json(results);
  });
});

// Monthly expenses per user
app.get('/api/expenses/monthly/:user_id', (req, res) => {
  const { user_id } = req.params;
  const sql = `
    SELECT 
      DATE_FORMAT(date, '%Y-%m') AS month, 
      SUM(amount) AS total
    FROM expenses
    WHERE user_id = ?
    GROUP BY DATE_FORMAT(date, '%Y-%m')
    ORDER BY DATE_FORMAT(date, '%Y-%m')
  `;

  db.query(sql, [user_id], (err, results) => {
    if (err) {
      console.error('Error in /api/expenses/monthly query:', err);
      return res.status(500).json({ message: 'Database error', error: err.message });
    }
    res.status(200).json(results);
  });
});

// ✅ FIXED Weekly expenses per user
app.get('/api/expenses/weekly/:user_id', (req, res) => {
  const { user_id } = req.params;

  const sql = `
    SELECT 
      year,
      week,
      CONCAT('Week ', week, ' (', year, ')') AS label,
      total
    FROM (
      SELECT 
        YEAR(date) AS year,
        WEEK(date, 1) AS week,
        SUM(amount) AS total
      FROM expenses
      WHERE user_id = ? AND date IS NOT NULL
      GROUP BY YEAR(date), WEEK(date, 1)
    ) AS weekly_summary
    ORDER BY year, week
  `;

  db.query(sql, [user_id], (err, results) => {
    if (err) {
      console.error('Error in /api/expenses/weekly query:', err.message);
      return res.status(500).json({
        message: 'Database error',
        error: err.message
      });
    }
    res.status(200).json(results);
  });
});

// Admin Signup
app.post('/admin-signup', async (req, res) => {
  const { name, email, username, password } = req.body;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const checkQuery = 'SELECT * FROM admins WHERE username = ? OR email = ?';

    db.query(checkQuery, [username, email], (err, results) => {
      if (err) return res.status(500).json({ message: 'Database error' });
      if (results.length > 0) {
        return res.status(409).json({ message: 'Username or email already exists' });
      }

      const insertQuery = 'INSERT INTO admins (name, email, username, password) VALUES (?, ?, ?, ?)';
      db.query(insertQuery, [name, email, username, hashedPassword], (err) => {
        if (err) return res.status(500).json({ message: 'Signup failed', error: err });
        res.status(200).json({ message: 'Admin registered successfully' });
      });
    });
  } catch (err) {
    res.status(500).json({ message: 'Error during admin signup', error: err.message });
  }
});

// Admin Login
app.post('/admin-login', (req, res) => {
  const { username, password } = req.body;
  const sql = 'SELECT * FROM admins WHERE username = ?';

  db.query(sql, [username], async (err, results) => {
    if (err) return res.status(500).json({ message: 'Database error' });
    if (results.length === 0) return res.status(401).json({ message: 'Admin not found' });

    const admin = results[0];
    const match = await bcrypt.compare(password, admin.password);
    if (!match) return res.status(401).json({ message: 'Invalid password' });

    res.status(200).json({ message: 'Login successful', admin });
  });
});

app.get('/admin/users', (req, res) => {
  db.query('SELECT username, email, status FROM users', (err, results) => {
    if (err) return res.status(500).json({ error: 'Failed to fetch users' });
    res.json({
      total: results.length,
      users: results,
    });
  });
});


app.get('/admin/manage-users', (req, res) => {
  db.query('SELECT id, username, status FROM users', (err, results) => {
    if (err) return res.status(500).json({ error: 'Failed to fetch users' });
    res.json(results);
  });
});

app.post('/admin/toggle-user-status', (req, res) => {
  const { userId, newStatus } = req.body;

  db.query(
    'UPDATE users SET status = ? WHERE id = ?',
    [newStatus, userId],
    (err, result) => {
      if (err) return res.status(500).json({ error: 'Update failed' });
      res.json({ success: true });
    }
  );
});

// Route: GET /admin/daily-expenses
app.get('/admin/daily-expenses', async (req, res) => {
  try {
    const [rows] = await db.promise().query(`
      SELECT date, SUM(amount) AS total
      FROM expenses
      GROUP BY date
      ORDER BY date
    `);

    res.json(rows);
  } catch (err) {
    console.error('Error fetching daily expenses:', err);
    res.status(500).json({ error: 'Failed to fetch daily expenses' });
  }
});



app.post('/login1', async (req, res) => {
  const { username, password } = req.body;

  db.query('SELECT * FROM users WHERE username = ?', [username], async (err, results) => {
    if (err) return res.status(500).json({ error: 'Database error' });

    if (results.length === 0) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const user = results[0];

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    req.session.userId = user.id;

    // ✅ Return userId to frontend
    res.status(200).json({ message: 'Login successful', userId: user.id });
  });
});


// Get logged-in user's ID from session
app.get('/session-user', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'You must be logged in.' });
  }
  res.json({ userId: req.session.userId });
});

// Update user settings
app.post('/update-user-settings', async (req, res) => {
  const userId = req.session.userId;
  if (!userId) return res.status(401).json({ error: 'Not logged in' });

  const { email, password } = req.body;

  if (!email && !password) {
    return res.status(400).json({ message: 'Email or password required' });
  }

  const updates = [];
  const values = [];

  if (email) {
    updates.push('email = ?');
    values.push(email);
  }

  if (password) {
    const hashed = await bcrypt.hash(password, 10);
    updates.push('password = ?');
    values.push(hashed);
  }

  values.push(userId);

  const sql = `UPDATE users SET ${updates.join(', ')} WHERE id = ?`;

  db.query(sql, values, (err) => {
    if (err) return res.status(500).json({ message: 'Update failed', error: err });
    res.json({ message: 'User settings updated successfully' });
  });
});



// ==================== START SERVER ====================
app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
