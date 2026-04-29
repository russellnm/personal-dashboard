const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Serve all static files (index.html, dashboard_project.js, gradient.png)
app.use(express.static(path.join(__dirname)));

// API endpoint to test environment variable
app.get('/api/message', (req, res) => {
    const greeting = process.env.GREETING || 'Hello from default!';
    res.json({ 
        message: greeting,
        greeting: greeting
    });
});

// Fallback: always return index.html for any unmatched route
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Personal Dashboard running on port ${PORT}`);
    console.log(`GREETING environment variable: ${process.env.GREETING || 'not set'}`);
});
