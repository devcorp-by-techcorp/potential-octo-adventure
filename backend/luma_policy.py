"""Fail-closed checks derived from docs/luma-response-audit-fix/."""

import re
import unicodedata

IMAGE_LANGUAGE = re.compile(
    r"\b(retouch\w*|photo-?shop\w*|edit(?:s|ed|ing)?|enhanc\w*|adjust\w*|correct\w*|"
    r"alter\w*|polish\w*|airbrush\w*|reshap\w*|filter\w*|soften\w*|"
    r"manipulat\w*|touch[ -]?ups?|post[ -]?production|skin smoothing|smooth skin|"
    r"body shaping|remov\w* (?:imperfections|blemishes)|"
    r"mak\w* (?:you|someone) look different|"
    r"(?:chang|improv)\w* (?:(?:to|in|your|the|their|any|how) )*"
    r"(?:appearance|you look|skin|face|body|features)|"
    r"modified after capture)\b",
    re.I,
)
# Luma never discusses money, on any surface. The studio does that itself.
PRICE_LANGUAGE = re.compile(
    r"[$€£]\s*\d|\b\d{1,3},\d{3}\b|"
    r"\b(?:aud|dollars?|pric(?:e|es|ed|ey|ing)|cost(?:s|ing)?|fees?|"
    r"quot(?:e|es|ed|ing|ations?)|discounts?|deposits?|retainers?|budgets?|"
    r"expensive|cheap\w*|afford\w*)\b",
    re.I,
)
# Illuminate Kids also never discusses what an organisation earns, or work done on photos after
# the shoot. Kept apart because the studio's Luma rightly talks about editorial commissions.
KIDS_LANGUAGE = re.compile(
    r"%|\b(?:commissions?|fundrais\w*|rebates?|profits?|revenue|percent(?:age)?s?|"
    r"(?:photo|image|picture)s? process\w*|process\w* (?:\w+ )?(?:photo|image|picture)s?)\b",
    re.I,
)
CONFIRMATION = re.compile(
    r"\b(confirm(?:ed|ation)\s*(?:booking|session|reservation)|"
    r"(?:booking|session|date|reservation)\s+(?:(?:is|has been|was)\s+)?"
    r"(?:confirmed|secured|reserved|booked|complete|all set)|"
    r"(?:you(?:'re| are)|we(?:'ve| have))\s+(?:now\s+)?booked|"
    r"(?:all set|locked in|no further action|see you (?:on|then))|"
    r"(?:secured|reserved) your (?:date|session)|your session is booked)\b",
    re.I,
)
PENDING = re.compile(
    r"tentative|pending confirmation|request (?:has been received|is with)|"
    r"studio will confirm|with the (?:studio|lead photographer)|"
    r"requested date has been recorded",
    re.I,
)
# No write tools are exposed to the model. In collecting state it cannot claim
# that it has submitted an enquiry, contacted the studio, or checked a calendar.
UNPERFORMED_ACTION = re.compile(
    r"\b(?:sent|submitted|forwarded|received|recorded|saved|held|reserved)\b|"
    r"with the (?:studio|lead photographer)|checked (?:the )?availability|"
    r"(?:date|time) (?:is|appears) available",
    re.I,
)


def validate_reply(text: str, state: str, surface: str = "studio") -> bool:
    text = unicodedata.normalize("NFKC", text).replace("’", "'").replace("—", "-")
    if not text.strip() or IMAGE_LANGUAGE.search(text) or PRICE_LANGUAGE.search(text):
        return False
    if surface == "kids" and KIDS_LANGUAGE.search(text):
        return False
    if state != "confirmed" and CONFIRMATION.search(text):
        return False
    if state == "collecting" and UNPERFORMED_ACTION.search(text):
        return False
    if state in {"tentative_request", "availability_hold", "awaiting_studio_confirmation"}:
        return bool(PENDING.search(text))
    return True


def safe_reply(state: str, surface: str = "studio") -> str:
    if surface == "kids":
        return (
            "That is one for the Illuminate Kids team to answer personally. Please use the "
            "enquiry form or email enquiries@illuminatekids.com.au. I can explain how photo day, "
            "consent and registration work."
        )
    if state == "awaiting_studio_confirmation":
        return (
            "Your tentative enquiry is with the studio, pending confirmation. "
            "Please contact the studio if you need to discuss your request."
        )
    return (
        "I can help you prepare an enquiry. Please use the enquiry form to review "
        "your preferred date and contact details before sending them. "
        "The studio checks availability, goes through what is included with you, "
        "and confirms bookings."
    )
