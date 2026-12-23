"""The public and entry surfaces for the web acceptance matrix, and the portal routes.

The viewport matrix in _ds says that its checkpoints "apply to every consumer-facing
surface without exception - authenticated, unauthenticated, modals, sheets, error/loading
states". Every route here comes from web/src/App.jsx and every state from the component that
produces it.

Ported from the owner's retired studio-suite_v2 repository (commit dae84c8). There,
`landing-content-error`, `client-signin` and `client-accept` could pass without showing what
they name. Here each surface states the API replies it gets and what the page must then show.

Fields:
  proof     selector that must be visible once the surface is open
  scope     root of the tap-target scan
  api       reply for each API path the page must call. Any other call fails the check
  sends     the body that a POST to an API path must carry
  shows     what must be visible: ("label", text), ("text", text), ("css", selector) or
            (role, accessible name)
  absent    the same, for what must not be there
  opens     the control that opens the surface
  steps     what to do once it is open: ("fill", label, text),
            ("select", label, option), ("check", label) or ("click", button name). The last step must call the last path in `after`
  after     more replies like `api`, for the calls that the steps make
  min_width, max_width, reason
            the sizes at which `opens` is offered, and why not elsewhere. The matrix checks
            that the control really is hidden at the other sizes
  targets   controls whose whole area must receive the tap
  reachable what must be readable inside `scope`, after scrolling if need be
  also      sizes to check as well as the sixteen checkpoints
"""

OVERLAY = "overlay"
PAGE = "page"

# Every value differs from the bundled copy, so a page showing one of these used the reply.
PUBLISHED = {
    "content": {
        "hero_description": "Published fixture: a description from the content service.",
        "hero_footnote": "Published fixture: a footnote.",
        "philosophy_title": "Published fixture: a studio note",
        "philosophy_description": "Published fixture: the text of the studio note.",
    },
    "revision": 1,
}
BUNDLED_HERO = (
    "A boutique studio for weddings, portraits and brand work — one photographer, "
    "a considered eye, and a private gallery of selected frames."
)
CONTENT_OK = {"/api/public/content": (200, PUBLISHED)}
CONTENT_DOWN = {"/api/public/content": (503, {"detail": "Fixture: content unavailable."})}

SIGNED_OUT = {"/api/auth/client/session": (401, {"detail": "Please sign in."})}
STAFF_SIGNED_OUT = {"/api/auth/session": (401, {"detail": "Please sign in."})}
INSPECT = "/api/auth/client/invitations/inspect"
STUDIO_DOWN = (503, {"detail": "The studio is temporarily unavailable. Please try again or email "
                               "the studio."})
INVALID_INVITATION = "This invitation is invalid. Ask the studio for a replacement."
MISSING_INVITATION = ("This invitation is invalid or its secret is missing. "
                      "Reopen the original invitation link.")
ACCEPT_HEADING = ("heading", "Accept your invitation")


def _surface(id, route, proof, api, shows, state="default", kind=PAGE, scope="body",
             absent=(), opens=None, min_width=None, max_width=None, reason="", targets=(),
             sends=None, steps=(), after=None, reachable=(), also=()):
    bounded = min_width is not None or max_width is not None
    if bounded != bool(reason):
        raise ValueError(f"{id}: give a reason exactly when the surface has a width limit")
    if bounded and not opens:
        raise ValueError(f"{id}: a width limit needs the control that opens the surface")
    if bool(steps) != bool(after):
        raise ValueError(f"{id}: give steps and after together")
    return {
        "id": id, "route": route, "state": state, "proof": proof, "kind": kind,
        "scope": scope, "api": api, "shows": tuple(shows), "absent": tuple(absent),
        "opens": opens, "min_width": min_width, "max_width": max_width, "reason": reason,
        "targets": tuple(targets), "sends": sends or {}, "steps": tuple(steps),
        "after": after or {}, "reachable": tuple(reachable), "also": tuple(also),
    }


BOOKING_SHOWS = [("heading", "Begin your enquiry"), ("label", "Your name"),
                 ("label", "Email address"), ("button", "Send enquiry")]

# Short windows, where an open panel has the least room. A phone on its side is a checkpoint.
SHORT = [(640, 360)]

# --- Public, unauthenticated: web/src/pages/Landing.jsx -------------------------------------
#
# On wide screens the header has no links to the page's sections. That is intended: it matches
# the owner's design reference (_ds/StudioSuite-Mobile.dc.html), whose header holds the logo,
# Luma, Reserve and Sign in. The older repository's report called it a defect. It isn't one.
PUBLIC = [
    _surface("landing-default", "/", ".studio-page", CONTENT_OK, scope=".studio-page",
             shows=[("text", PUBLISHED["content"]["hero_description"]),
                    ("heading", PUBLISHED["content"]["philosophy_title"]),
                    ("css", ".published-studio-note"), ("link", "Illuminate Studios home"),
                    ("link", "Sign in")],
             targets=[".marketing-brand"]),
    _surface("landing-portfolio", "/", "#portfolio .gallery-reel", CONTENT_OK,
             scope=".portfolio-section",
             shows=[("heading", "Recent work"), ("button", "Scroll gallery right")]),
    _surface("landing-investment", "/", "#investment .collections-grid", CONTENT_OK,
             scope=".investment-section",
             shows=[("heading", "Three ways to work together"),
                    ("button", "Enquire about Essentials")]),
    _surface("landing-menu-open", "/", "#main-navigation", CONTENT_OK, state="nav-open",
             scope="#main-navigation", opens=".menu-toggle", max_width=1151,
             reason="The menu button is for compact screens. The wide header leaves the "
                    "section links out on purpose; see the note above.",
             shows=[("link", "Portfolio"), ("link", "Experience"), ("link", "Investment"),
                    ("link", "Print collection")]),
    _surface("landing-luma-open", "/", ".luma-panel", CONTENT_OK, state="overlay",
             kind=OVERLAY, scope=".luma-panel", opens='button[aria-label="Ask Luma"]',
             shows=[("button", "Review and send an enquiry"),
                    ("label", "Your message to Luma"), ("button", "Send message")],
             targets=[".chat-book", ".chat-input button"], reachable=[".chat-disclosure"],
             also=SHORT),
    _surface("landing-luma-error", "/", ".luma-panel", CONTENT_OK, state="service-error",
             kind=OVERLAY, scope=".luma-panel", opens='button[aria-label="Ask Luma"]',
             steps=[("fill", "Your message to Luma", "Do you photograph elopements?"),
                    ("click", "Send message")],
             after={"/api/luma/chat": STUDIO_DOWN},
             shows=[("alert", None), ("link", "Email the studio"),
                    ("label", "Your message to Luma")],
             targets=[".chat-error a", ".chat-book", ".chat-input button"],
             reachable=[".chat-error", ".chat-disclosure"], also=SHORT),
    _surface("landing-booking-open", "/", "dialog.studio-dialog", CONTENT_OK,
             state="overlay", kind=OVERLAY, scope="dialog.studio-dialog",
             opens=".header-reserve", min_width=560,
             reason="The phone header has no room for Reserve. The same dialog opens from the "
                    "collection cards and the footer.",
             shows=BOOKING_SHOWS, targets=[".consent"]),
    _surface("landing-booking-open-collection", "/", "dialog.studio-dialog", CONTENT_OK,
             state="overlay", kind=OVERLAY, scope="dialog.studio-dialog",
             opens="#investment .collections-grid button",
             shows=BOOKING_SHOWS, targets=[".consent"]),
    _surface("landing-booking-error", "/", "dialog.studio-dialog", CONTENT_OK,
             state="service-error", kind=OVERLAY, scope="dialog.studio-dialog",
             opens="#investment .collections-grid button",
             steps=[("fill", "Your name", "Test Visitor"),
                    ("fill", "Email address", "visitor@example.test"),
                    ("fill", "Preferred date", "2099-12-20"),
                    ("check", "I agree that the studio may store these details and contact me "
                              "about this enquiry."),
                    ("click", "Send enquiry")],
             after={"/api/bookings": STUDIO_DOWN},
             shows=[*BOOKING_SHOWS, ("alert", None)],
             targets=[".form-error a"], reachable=[".form-error"], also=SHORT),
    _surface("landing-gallery-open", "/", "dialog.photo-dialog", CONTENT_OK,
             state="overlay", kind=OVERLAY, scope="dialog.photo-dialog", opens=".reel-frame",
             shows=[("button", "Close dialog"), ("button", "Previous"), ("button", "Next")]),
    # The content request fails, so the page must fall back to its bundled copy, without an
    # error message and without any studio note, which only exists as published content.
    _surface("landing-content-error", "/", ".studio-page", CONTENT_DOWN,
             state="service-error", scope=".studio-page",
             shows=[("text", BUNDLED_HERO), ("heading", "Recent work"),
                    ("heading", "Three ways to work together")],
             absent=[("text", PUBLISHED["content"]["hero_description"]),
                     ("css", ".published-studio-note"), ("alert", None)]),
]

# --- Illuminate Kids: web/src/pages/Kids.jsx -------------------------------------------------
KIDS_FORM = [("heading", "Book a photo day"), ("label", "Organisation name"),
             ("label", "Type of organisation"), ("label", "Your name"),
             ("label", "Email address"), ("button", "Send enquiry")]
KIDS = [
    _surface("kids-default", "/kids", ".kids-page", {}, scope=".kids-page",
             shows=[("heading", "School and club photos, handled with care."),
                    ("button", "Enquire for your organisation"),
                    ("heading", "Register your child"),
                    ("heading", "You choose each one, for each child"),
                    ("link", "Illuminate Studios main site")],
             absent=[("alert", None)], targets=[".kids-brand", ".kids-footer p a"]),
    _surface("kids-luma-open", "/kids", ".luma-panel", {}, state="overlay",
             kind=OVERLAY, scope=".luma-panel", opens=".kids-hero .secondary",
             shows=[("button", "Send an enquiry"), ("label", "Your message to Luma"),
                    ("button", "Send message")],
             targets=[".chat-book", ".chat-input button"], reachable=[".chat-disclosure"],
             also=SHORT),
    _surface("kids-luma-error", "/kids", ".luma-panel", {}, state="service-error",
             kind=OVERLAY, scope=".luma-panel", opens=".kids-hero .secondary",
             steps=[("fill", "Your message to Luma", "How does consent work?"),
                    ("click", "Send message")],
             after={"/api/luma/chat": STUDIO_DOWN},
             shows=[("alert", None), ("link", "Email the studio")],
             targets=[".chat-error a", ".chat-book", ".chat-input button"],
             reachable=[".chat-error", ".chat-disclosure"], also=SHORT),
    _surface("kids-enquiry-open", "/kids", "dialog.kids-dialog", {}, state="overlay",
             kind=OVERLAY, scope="dialog.kids-dialog", opens=".kids-hero button",
             shows=KIDS_FORM, targets=[".consent"], also=SHORT),
    _surface("kids-enquiry-error", "/kids", "dialog.kids-dialog", {}, state="service-error",
             kind=OVERLAY, scope="dialog.kids-dialog", opens=".kids-hero button",
             steps=[("fill", "Organisation name", "Example Kindergarten"),
                    ("select", "Type of organisation", "Primary school"),
                    ("fill", "Preferred date", "2099-12-20"),
                    ("fill", "Your name", "Test Visitor"),
                    ("fill", "Email address", "visitor@example.test"),
                    ("check", "I agree that the studio may store these details and contact me "
                              "about this enquiry."),
                    ("click", "Send enquiry")],
             after={"/api/bookings": STUDIO_DOWN}, shows=[*KIDS_FORM, ("alert", None)],
             targets=[".form-error a"], reachable=[".form-error"], also=SHORT),
]

# --- Entry and routing: Client.jsx, Studio.jsx and PortalEntry.jsx --------------------------
# No real account or invitation is used. The replies match backend/client_access.py.
ENTRY = [
    _surface("client-signin", "/client", ".portal-entry", SIGNED_OUT,
             shows=[("heading", "Client sign-in"), ("label", "Client email"),
                    ("label", "Password"), ("button", "Sign in"),
                    ("link", "Back to the studio")],
             absent=[("alert", None)], targets=[".portal-entry p a"]),
    _surface("client-accept-missing-link", "/client/accept", ".portal-entry", SIGNED_OUT,
             state="missing-invitation",
             shows=[ACCEPT_HEADING, ("text", MISSING_INVITATION), ("link", "Client sign-in"),
                    ("link", "Back to the studio")],
             absent=[("button", "Accept invitation"), ("label", "Choose a password")],
             targets=[".portal-entry > a:not(.studio-button)"]),
    _surface("client-accept-invalid-link", "/client/accept#invalid-fixture", ".portal-entry",
             {**SIGNED_OUT, INSPECT: (404, {"detail": INVALID_INVITATION})},
             state="invalid-invitation", sends={INSPECT: {"token": "invalid-fixture"}},
             shows=[ACCEPT_HEADING, ("text", INVALID_INVITATION),
                    ("button", "Check invitation again"), ("link", "Client sign-in")],
             absent=[("button", "Accept invitation"), ("label", "Choose a password")]),
    _surface("client-accept-new-account", "/client/accept#pending-fixture", ".portal-entry",
             {**SIGNED_OUT, INSPECT: (200, {"status": "pending", "existing_account": False,
                                            "email": "invited@example.test"})},
             state="pending-invitation", sends={INSPECT: {"token": "pending-fixture"}},
             shows=[ACCEPT_HEADING, ("label", "Choose a password"),
                    ("button", "Accept invitation"), ("button", "Check invitation status")],
             absent=[("alert", None)]),
    _surface("studio-signin", "/studio", ".portal-entry", STAFF_SIGNED_OUT,
             shows=[("heading", "Studio sign-in"), ("label", "Staff email"),
                    ("label", "Password"), ("button", "Sign in"),
                    ("link", "Back to the studio")],
             absent=[("alert", None)], targets=[".portal-entry p a"]),
    _surface("not-found", "/no-such-page", ".portal-entry", {}, scope=".portal-entry",
             shows=[("heading", "Page not found"), ("link", "Back to the studio")]),
]

# --- Authenticated portal, checked by portal_shell.py ---------------------------------------
# Every route in the service-error state, and PORTAL_EMPTY_ROUTES in the empty state. The
# loading and conflict states are not covered by the matrix.
STUDIO_ROUTES = [
    "/studio/home", "/studio/enquiries", "/studio/bookings", "/studio/contacts",
    "/studio/content", "/studio/operations", "/studio/booking-resources",
    "/studio/booking-drafts", "/studio/reporting", "/studio/enquiries/layout-fixture",
    "/studio/bookings/layout-fixture",
]
CLIENT_ROUTES = ["/client/home", "/client/enquiries/layout-fixture"]
PORTAL_EMPTY_ROUTES = ["/studio/home", "/studio/contacts", "/studio/enquiries", "/client/home"]


def applicable(surface, width):
    """Whether the surface is offered at this width."""
    return ((surface["max_width"] is None or width <= surface["max_width"])
            and (surface["min_width"] is None or width >= surface["min_width"]))
