"""Real email delivery over SMTP. If SMTP isn't configured, emails are recorded (status 'logged') but not sent."""
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

from .config import settings

# Addresses on these domains can never receive mail. The sample data uses them, so a demo can't email real people.
_NEVER_SEND = (".example", ".test", ".invalid", ".localhost", "example.com", "example.org", "example.net")


class EmailError(Exception):
    pass


def configured() -> bool:
    return bool(settings.smtp_host and settings.smtp_from)


def is_placeholder(addr: str) -> bool:
    domain = addr.rsplit("@", 1)[-1].lower()
    return any(domain == d.lstrip(".") or domain.endswith(d) for d in _NEVER_SEND)


def deliver(to_email: str, subject: str, body: str, sender_name: str, reply_to: str) -> tuple[str, str]:
    """Returns ('sent', '') or ('logged', reason). Raises EmailError if SMTP is configured but delivery fails."""
    if not configured():
        return "logged", "SMTP is not configured"
    if is_placeholder(to_email):
        return "logged", "sample address, not delivered"
    msg = EmailMessage()
    msg["From"] = formataddr((sender_name, settings.smtp_from))
    msg["To"] = to_email
    msg["Reply-To"] = reply_to
    msg["Subject"] = subject
    msg.set_content(body)
    try:
        if settings.smtp_ssl:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=20, context=ssl.create_default_context()) as s:
                _login_and_send(s, msg)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
                s.ehlo()
                if s.has_extn("starttls"):
                    s.starttls(context=ssl.create_default_context())
                    s.ehlo()
                _login_and_send(s, msg)
    except (smtplib.SMTPException, OSError) as e:
        raise EmailError(f"SMTP delivery failed: {e}") from e
    return "sent", ""


def _login_and_send(s, msg):
    if settings.smtp_user:
        s.login(settings.smtp_user, settings.smtp_password)
    s.send_message(msg)
