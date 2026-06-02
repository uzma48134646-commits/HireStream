import { query } from '../db/index.js';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';

const sendFreezeNotification = async (recruiterEmail, recruiterName, reason) => {
    if (!process.env.SMTP_HOST || !process.env.SMTP_PORT || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.EMAIL_FROM) {
        console.warn('SMTP settings are not fully configured. Freeze email will not be sent.');
        return;
    }

    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
        },
    });

    const message = {
        from: process.env.EMAIL_FROM,
        to: recruiterEmail,
        subject: 'Your recruiter account has been frozen',
        html: `
            <p>Hi ${recruiterName},</p>
            <p>Your recruiter account has been frozen by the admin.</p>
            <p><strong>Reason:</strong> ${reason}</p>
            <p>If you believe this is a mistake, please contact the admin.</p>
        `,
    };

    await transporter.sendMail(message);
};

// ADMIN ONLY: View all recruiters
export const getAllRecruiters = async (req, res) => {
    try {
        const result = await query("SELECT id, name, email, role, status, company_name, freeze_reason FROM users WHERE role = 'recruiter'");
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

export const toggleRecruiterStatus = async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body;
    try {
        // Get current status and recruiter info
        const current = await query("SELECT status, email, name FROM users WHERE id = $1 AND role = 'recruiter'", [id]);
        if (current.rows.length === 0) return res.status(404).json({ message: "Recruiter not found" });

        const existing = current.rows[0];
        const newStatus = existing.status === 'active' ? 'frozen' : 'active';

        if (newStatus === 'frozen' && (!reason || !reason.trim())) {
            return res.status(400).json({ message: 'Freeze reason is required when freezing a recruiter account.' });
        }

        const updateQuery = newStatus === 'frozen'
            ? "UPDATE users SET status = $1, freeze_reason = $2 WHERE id = $3"
            : "UPDATE users SET status = $1, freeze_reason = NULL WHERE id = $2";
        const updateValues = newStatus === 'frozen'
            ? [newStatus, reason.trim(), id]
            : [newStatus, id];

        await query(updateQuery, updateValues);

        if (newStatus === 'frozen') {
            try {
                await sendFreezeNotification(existing.email, existing.name, reason.trim());
            } catch (emailErr) {
                console.error('Failed to send freeze notification email:', emailErr.message);
            }
        }

        res.json({ message: `Recruiter status updated to ${newStatus}` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// RECRUITER ONLY: Create Interviewer accounts
export const createInterviewer = async (req, res) => {
    const { name, email, password } = req.body;
    const recruiter_id = req.user.id;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await query(
            "INSERT INTO users (name, email, password, role, status, recruiter_id) VALUES ($1, $2, $3, 'interviewer', 'active', $4) RETURNING id, name, email",
            [name, email, hashedPassword, recruiter_id]
        );
        res.status(201).json({ message: "Interviewer account created.", interviewer: result.rows[0] });
    } catch (err) {
        res.status(500).json({ error: "Interviewer email already exists." });
    }
};

export const getInterviewers = async (req, res) => {
    const recruiter_id = req.user.id;
    try {
        const result = await query("SELECT id, name, email, status FROM users WHERE role = 'interviewer' AND recruiter_id = $1", [recruiter_id]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

export const deleteInterviewer = async (req, res) => {
    const { id } = req.params;
    const recruiter_id = req.user.id;
    try {
        const result = await query("DELETE FROM users WHERE id = $1 AND role = 'interviewer' AND recruiter_id = $2 RETURNING id", [id, recruiter_id]);
        if (result.rows.length === 0) return res.status(404).json({ error: "Interviewer not found or unauthorized" });
        res.json({ message: "Interviewer deleted successfully." });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};