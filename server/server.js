
const express = require("express");
const path = require("path");
const { MongoClient } = require("mongodb");
const session = require("express-session");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const app = express();
const PORT = 3000;

const client = new MongoClient(process.env.MONGODB_URI);
let leadsCollection;

app.use(express.json());

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 60 * 60 * 1000
    }
}));

app.use(express.static(path.join(__dirname, "../public"), {
    index: false
}));

const adminPasswordHash = bcrypt.hashSync(
    process.env.ADMIN_PASSWORD,
    10
);

// Admin login
app.post("/api/login", async (req, res) => {
    const { username, password } = req.body;

    const usernameMatches = username === process.env.ADMIN_USERNAME;
    const passwordMatches = await bcrypt.compare(
        password || "",
        adminPasswordHash
    );

    if (!usernameMatches || !passwordMatches) {
        return res.status(401).json({
            message: "Invalid username or password"
        });
    }

    req.session.isAdmin = true;

    res.json({
        message: "Login successful"
    });
});

// Admin logout
app.post("/api/logout", (req, res) => {
    req.session.destroy(() => {
        res.json({ message: "Logged out successfully" });
    });
});

// Protect lead APIs
function requireAdmin(req, res, next) {
    if (req.session.isAdmin) {
        return next();
    }

    res.status(401).json({
        message: "Please login first"
    });
}

// Login page or dashboard
app.get("/", (req, res) => {
    if (req.session.isAdmin) {
        return res.sendFile(path.join(__dirname, "../public/index.html"));
    }

    res.sendFile(path.join(__dirname, "../public/login.html"));
});

// Start server
async function startServer() {
    try {
        await client.connect();
        console.log("Successfully connected to MongoDB!");

        const db = client.db("clientleadcrm");
        leadsCollection = db.collection("leads");

        // Get all leads
        app.get("/api/leads", requireAdmin, async (req, res) => {
            try {
                const leads = await leadsCollection.find({}).toArray();
                res.json(leads);
            } catch (err) {
                res.status(500).json({ message: err.message });
            }
        });

        // Add a new lead
        app.post("/api/leads", requireAdmin, async (req, res) => {
            try {
                const { name, email, source } = req.body;

                if (!name || !email || !source) {
                    return res.status(400).json({
                        message: "Please provide all lead details"
                    });
                }

                const newLead = {
                    id: Date.now(),
                    name,
                    email,
                    source,
                    status: "New",
                    notes: "",
                    followUp: ""
                };

                await leadsCollection.insertOne(newLead);
                res.status(201).json(newLead);
            } catch (err) {
                res.status(500).json({ message: err.message });
            }
        });

        // Update lead
        app.patch("/api/leads/:id", requireAdmin, async (req, res) => {
            try {
                const id = Number(req.params.id);
                const updates = {};

                if (req.body.status !== undefined) updates.status = req.body.status;
                if (req.body.notes !== undefined) updates.notes = req.body.notes;
                if (req.body.followUp !== undefined) updates.followUp = req.body.followUp;

                const result = await leadsCollection.updateOne(
                    { id },
                    { $set: updates }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ message: "Lead not found" });
                }

                const updatedLead = await leadsCollection.findOne({ id });
                res.json(updatedLead);
            } catch (err) {
                res.status(500).json({ message: err.message });
            }
        });

        // Delete lead
        app.delete("/api/leads/:id", requireAdmin, async (req, res) => {
            try {
                const result = await leadsCollection.deleteOne({
                    id: Number(req.params.id)
                });

                if (result.deletedCount === 0) {
                    return res.status(404).json({ message: "Lead not found" });
                }

                res.json({ message: "Lead deleted successfully" });
            } catch (err) {
                res.status(500).json({ message: err.message });
            }
        });

        app.listen(PORT, "127.0.0.1", () => {
            console.log(`CRM Server running at http://127.0.0.1:${PORT}`);
        });

    } catch (err) {
        console.error("MongoDB connection failed:", err);
    }
}

startServer();
