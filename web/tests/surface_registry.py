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
  shows     what must be visible: ("label", text), ("text", text) or (role, accessible name)
  absent    the same, for what must not be there
  opens     the control that opens the surface
  min_width, max_width, reason
            the sizes at which `opens` is offered, and why not elsewhere. The matrix checks
            that the control really is hidden at the other sizes
  targets   controls whose whole area must receive the tap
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
INVALID_INVITATION = "This invitation is invalid. Ask the studio for a replacement."
MISSING_INVITATION = ("This invitation is invalid or its secret is missing. "
                      "Reopen the original invitation link.")
ACCEPT_HEADING = ("heading", "Accept your invitation")


def _surface(id, route, proof, api, shows, state="default", kind=PAGE, scope="body",
             absent=(), opens=None, min_width=None, max_width=None, reason="", targets=()):
    bounded = min_width is not None or max_width is not None
    if bounded != bool(reason):
        raise ValueError(f"{id}: give a reason exactly when the surface has a width limit")
    if bounded and not opens:
        raise ValueError(f"{id}: a width limit needs the control that opens the surface")
    return {
        "id": id, "route": route, "state": state, "proof": proof, "kind": kind,
        "scope": scope, "api": api, "shows": tuple(shows), "absent": tuple(absent),
        "opens": opens, "min_width": min_width, "max_width": max_width, "reason": reason,
        "targets": tuple(targets),
    }


BOOKING_SHOWS = [("heading", "Begin your enquiry"), ("label", "Your name"),
                 ("label", "Email address"), ("button", "Send enquiry")]

# --- Public, unauthenticated: web/src/pages/Landing.jsx -------------------------------------
#
# On wide screens the header has no links to the page's sections. That is intended: it matches
# the owner's design reference (_ds/StudioSuite-Mobile.dc.html), whose header holds the logo,
# Luma, Reserve and Sign in. The older repository's report called it a defect. It isn't one.
PUBLIC = [
    _surface("landing-default", "/", ".studio-page", CONTENT_OK, scope=".studio-page",
             shows=[("text", PUBLISHED["content"]["hero_description"]),
                    ("heading", PUBLISHED["content"]["philosophy_title"]),
                    ("link", "Illuminate Studios home"), ("link", "Sign in")],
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
             targets=[".chat-book", ".chat-input button"]),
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
    _surface("landing-gallery-open", "/", "dialog.photo-dialog", CONTENT_OK,
             state="overlay", kind=OVERLAY, scope="dialog.photo-dialog", opens=".reel-frame",
             shows=[("button", "Close dialog"), ("button", "Previous"), ("button", "Next")]),
    # The content request fails, so the page must fall back to its bundled copy, without an
    # error message and without the studio note, which only exists as published content.
    _surface("landing-content-error", "/", ".studio-page", CONTENT_DOWN,
             state="service-error", scope=".studio-page",
             shows=[("text", BUNDLED_HERO), ("heading", "Recent work"),
                    ("heading", "Three ways to work together")],
             absent=[("text", PUBLISHED["content"]["hero_description"]),
                     ("heading", PUBLISHED["content"]["philosophy_title"]), ("alert", None)]),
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
             state="invalid-invitation",
             shows=[ACCEPT_HEADING, ("text", INVALID_INVITATION),
                    ("button", "Check invitation again"), ("link", "Client sign-in")],
             absent=[("button", "Accept invitation"), ("label", "Choose a password")]),
    _surface("client-accept-new-account", "/client/accept#pending-fixture", ".portal-entry",
             {**SIGNED_OUT, INSPECT: (200, {"status": "pending", "existing_account": False,
                                            "email": "invited@example.test"})},
             state="pending-invitation",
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
