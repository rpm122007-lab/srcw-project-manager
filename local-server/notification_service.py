"""
Notification engine for the SRCW Final-Year Project Monitoring Portal (Section 11).
Supports all 8 trigger types, logs every attempt in Notification_Log,
prevents duplicate sends for the same (Recipient_Email, Type, Period_Key / Related_Record_ID),
and supports authorised manual resend.
"""

from __future__ import annotations

import smtplib
from email.message import EmailMessage
from typing import Any, Dict, List
import os

from db import log_audit, make_id, rows_to_dicts, utc_now_iso


def send_notification(
    conn,
    recipient_email: str,
    notif_type: str,
    related_record_id: str,
    period_key: str,
    subject: str,
    body: str,
    force_resend: bool = False,
) -> Dict[str, Any]:
    """
    Logs and optionally delivers an email via SMTP if SRCW_SMTP_HOST is configured;
    otherwise records local delivery simulation cleanly in Notification_Log.
    Prevents duplicate notifications unless `force_resend=True`.
    """
    recipient = recipient_email.strip().lower()
    if not force_resend:
        dup = conn.execute(
            """SELECT Notification_ID FROM Notification_Log
               WHERE LOWER(Recipient_Email) = ? AND Type = ? AND Period_Key = ? AND Related_Record_ID = ?
               AND Delivery_Status IN ('SENT', 'LOGGED_LOCAL')""",
            (recipient, notif_type, period_key, related_record_id),
        ).fetchone()
        if dup:
            return {
                "skipped": True,
                "reason": "DUPLICATE_PREVENTED",
                "existing_id": dup["Notification_ID"],
                "recipient": recipient,
                "type": notif_type,
            }

    notif_id = make_id("NTF")
    now = utc_now_iso()
    status = "LOGGED_LOCAL"
    error_details = ""

    smtp_host = os.environ.get("SRCW_SMTP_HOST", "").strip()
    if smtp_host:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = os.environ.get("SRCW_SMTP_FROM", "noreply@srcw.ac.in")
            msg["To"] = recipient
            msg.set_content(body)
            port = int(os.environ.get("SRCW_SMTP_PORT", "587"))
            with smtplib.SMTP(smtp_host, port, timeout=10) as server:
                server.starttls()
                user = os.environ.get("SRCW_SMTP_USER", "")
                pwd = os.environ.get("SRCW_SMTP_PASS", "")
                if user and pwd:
                    server.login(user, pwd)
                server.send_message(msg)
            status = "SENT"
        except Exception as exc:
            status = "FAILED"
            error_details = str(exc)

    conn.execute(
        """INSERT INTO Notification_Log
           (Notification_ID, Recipient_Email, Type, Related_Record_ID, Period_Key, Subject, Body, Sent_At, Delivery_Status, Error_Details)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (notif_id, recipient, notif_type, related_record_id, period_key, subject, body, now, status, error_details),
    )

    return {
        "skipped": False,
        "Notification_ID": notif_id,
        "Recipient_Email": recipient,
        "Type": notif_type,
        "Period_Key": period_key,
        "Delivery_Status": status,
        "Error_Details": error_details,
    }


def dispatch_scheduled_notifications(conn, trigger_type: str, actor_email: str, period_key: str = "") -> List[Dict[str, Any]]:
    """
    Executes scheduled notification batches (Section 11):
    - WEEKLY_STUDENT_REMINDER
    - WEEKLY_GUIDE_SUMMARY
    - FORTNIGHTLY_HOD_SUMMARY
    - MONTHLY_DEAN_SUMMARY
    - PRE_REVIEW_REMINDER
    """
    period = period_key or utc_now_iso()[:10]
    results: List[Dict[str, Any]] = []

    if trigger_type == "WEEKLY_STUDENT_REMINDER":
        students = rows_to_dicts(conn.execute("SELECT * FROM Student_Master WHERE Active_Status = 'ACTIVE'").fetchall())
        for s in students:
            res = send_notification(
                conn,
                s["College_Email"],
                "WEEKLY_STUDENT_REMINDER",
                s["Student_ID"],
                period,
                "SRCW Project Portal: Weekly Progress Update Reminder",
                f"Dear {s['Student_Name']},\n\nPlease submit your weekly project progress update, GitHub commits, and evidence in the SRCW Project Monitoring Portal before Saturday review.\n",
            )
            results.append(res)

    elif trigger_type == "WEEKLY_GUIDE_SUMMARY":
        guides = rows_to_dicts(conn.execute("SELECT * FROM Faculty_Master WHERE Active_Status = 'ACTIVE' AND Faculty_ID IN (SELECT DISTINCT Faculty_ID FROM Guide_Allotment WHERE Active_Status = 'ACTIVE')").fetchall())
        for g in guides:
            allotted = rows_to_dicts(
                conn.execute(
                    """SELECT s.Student_ID, s.Register_No, s.Student_Name,
                              (SELECT MAX(Week_No) FROM Progress_Updates p WHERE p.Student_ID = s.Student_ID) AS Latest_Week
                       FROM Student_Master s
                       JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
                       WHERE ga.Faculty_ID = ?""",
                    (g["Faculty_ID"],),
                ).fetchall()
            )
            lines = [f"- {r['Register_No']} {r['Student_Name']}: Latest Week = {r['Latest_Week'] or 'None'}" for r in allotted]
            res = send_notification(
                conn,
                g["College_Email"],
                "WEEKLY_GUIDE_SUMMARY",
                g["Faculty_ID"],
                period,
                "SRCW Project Portal: Weekly Allotted Student Summary",
                f"Dear {g['Faculty_Name']},\n\nWeekly summary of your allotted students:\n" + "\n".join(lines),
            )
            results.append(res)

    elif trigger_type == "FORTNIGHTLY_HOD_SUMMARY":
        hods = rows_to_dicts(conn.execute("SELECT * FROM User_Master WHERE Role = 'HoD' AND Active_Status = 'ACTIVE'").fetchall())
        total = conn.execute("SELECT COUNT(*) FROM Student_Master WHERE Active_Status = 'ACTIVE'").fetchone()[0]
        projects = conn.execute("SELECT COUNT(*) FROM Project_Master").fetchone()[0]
        for h in hods:
            res = send_notification(
                conn,
                h["College_Email"],
                "FORTNIGHTLY_HOD_SUMMARY",
                h["Department_ID"],
                period,
                "SRCW Project Portal: Fortnightly Department Progress Summary",
                f"Dear {h['Display_Name']},\n\nDepartment Active Students: {total}\nRegistered Projects: {projects}\nPlease inspect delayed projects and pending reviews in your HoD dashboard.",
            )
            results.append(res)

    elif trigger_type == "MONTHLY_DEAN_SUMMARY":
        deans = rows_to_dicts(conn.execute("SELECT * FROM User_Master WHERE Role = 'Dean' AND Active_Status = 'ACTIVE'").fetchall())
        total = conn.execute("SELECT COUNT(*) FROM Student_Master WHERE Active_Status = 'ACTIVE'").fetchone()[0]
        approved = conn.execute("SELECT COUNT(*) FROM Project_Master WHERE Approval_Status = 'Approved'").fetchone()[0]
        ready = conn.execute("SELECT COUNT(*) FROM Project_Master WHERE Demo_Ready = 1").fetchone()[0]
        for d in deans:
            res = send_notification(
                conn,
                d["College_Email"],
                "MONTHLY_DEAN_SUMMARY",
                "DEPT-CS",
                period,
                "SRCW Project Portal: Monthly Department Progress Report",
                f"Dear {d['Display_Name']},\n\nB.Sc. CS Monthly Summary:\nActive Students: {total}\nApproved Proposals: {approved}\nDemo Ready: {ready}",
            )
            results.append(res)

    elif trigger_type == "PRE_REVIEW_REMINDER":
        students = rows_to_dicts(
            conn.execute(
                """SELECT s.Student_ID, s.Student_Name, s.College_Email, f.College_Email AS Guide_Email, f.Faculty_Name
                   FROM Student_Master s
                   LEFT JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
                   LEFT JOIN Faculty_Master f ON f.Faculty_ID = ga.Faculty_ID
                   WHERE s.Active_Status = 'ACTIVE'"""
            ).fetchall()
        )
        for s in students:
            results.append(
                send_notification(
                    conn,
                    s["College_Email"],
                    "PRE_REVIEW_REMINDER",
                    s["Student_ID"],
                    period,
                    "SRCW Project Portal: Review & PDF Preparation Reminder",
                    f"Dear {s['Student_Name']},\n\nPlease update all project details and generate/print your Review PDF before the upcoming review.",
                )
            )
            if s.get("Guide_Email"):
                results.append(
                    send_notification(
                        conn,
                        s["Guide_Email"],
                        "PRE_REVIEW_REMINDER",
                        s["Student_ID"],
                        period,
                        f"SRCW Project Portal: Upcoming Review for {s['Student_Name']}",
                        f"Dear {s['Faculty_Name']},\n\nReminder: Upcoming review scheduled for {s['Student_Name']}.",
                    )
                )
    else:
        raise ValueError(f"Unsupported notification trigger type: {trigger_type}")

    log_audit(conn, actor_email, "DISPATCH_NOTIFICATIONS", "Notification_Log", trigger_type, f"Dispatched {trigger_type} for period {period} ({len(results)} items).")
    return results
