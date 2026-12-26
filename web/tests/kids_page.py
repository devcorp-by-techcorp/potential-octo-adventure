"""The public Illuminate Kids page: a real enquiry, from the home page to the studio inbox."""

import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from pymongo import MongoClient

BASE = os.getenv("ENTRY_TEST_URL", "http://127.0.0.1:5173")
CONSENT = "I agree that the studio may store these details and contact me about this enquiry."
MESSAGE = (
    "Organisation: Example Kindergarten\nType: Kinder / kindergarten\n"
    "Approx. number of children: 45\nOther dates that suit: Term 2, Tuesdays\n\n"
    "Two rooms, mornings only."
)


def fill(page):
    page.get_by_label("Organisation name").fill("Example Kindergarten")
    page.get_by_label("Type of organisation").select_option("Kinder / kindergarten")
    page.get_by_label("Approx. number of children").fill("45")
    page.get_by_label("Preferred date").fill("2099-12-20")
    page.get_by_label("Other dates that suit").fill("Term 2, Tuesdays")
    page.get_by_label("Your name").fill("Alex Example")
    page.get_by_label("Email address").fill("alex@example.test")
    page.get_by_label("Anything else we should know?").fill("Two rooms, mornings only.")


with (
    MongoClient(os.environ["BROWSER_MONGODB_URI"]) as mongo,
    sync_playwright() as playwright,
):
    enquiries = mongo["studio_suite_browser_test"].booking_requests
    enquiries.delete_many({})
    browser = playwright.chromium.launch(
        executable_path="/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else None,
        headless=True,
    )
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    # Both ways in from the home page, and the way back.
    page.goto(BASE)
    page.get_by_role("button", name="Open menu", exact=True).click()
    page.get_by_role("navigation").get_by_role("link", name="Illuminate Kids").click()
    expect(page).to_have_url(BASE + "/kids")
    page.get_by_role("link", name="Illuminate Studios main site").click()
    expect(page).to_have_url(BASE + "/")
    page.get_by_role("link", name="Visit Illuminate Kids").click()
    expect(page.get_by_role("heading", level=1)).to_contain_text("School and club photos")
    expect(page).to_have_title("Illuminate Kids — School and club photography")

    # Parents are told who gives them a code. The form is in the app, which Vite does not serve.
    parents = page.locator(".kids-card.gold")
    expect(parents).to_contain_text("Your organisation will let you know when registrations open")
    expect(parents.get_by_role("link", name="Register your child", exact=True)).to_have_attribute(
        "href", "/app/kids/register"
    )

    # The Kids assistant answers for itself, hands over to the form, and gives focus back.
    chat = page.get_by_role("button", name="Chat with Luma", exact=True)
    chat.click()
    panel = page.get_by_role("region", name="Chat with Luma")
    # Close, enquire and send. Luma never offers ready-made questions as buttons.
    expect(panel.get_by_role("button")).to_have_count(3)
    expect(panel.get_by_role("log")).to_have_text(
        re.compile(r"^Good (morning|afternoon|evening)\. I’m Luma, the Illuminate Kids assistant")
    )
    page.get_by_label("Your message to Luma").fill("How does consent work?")
    page.get_by_role("button", name="Send message", exact=True).click()
    expect(panel).to_contain_text("Every consent option starts switched off.")
    expect(page.locator("body")).not_to_contain_text(re.compile(r"\bAI\b|OpenAI"))
    expect(panel.get_by_role("button")).to_have_count(3)
    page.get_by_role("button", name="Close Luma chat").click()
    expect(chat).to_be_focused()
    chat.click()
    expect(panel).to_contain_text("Every consent option starts switched off.")
    panel.get_by_role("button", name="Send an enquiry").click()
    expect(page.get_by_role("dialog", name="Book a photo day")).to_be_visible()
    expect(panel).to_be_hidden()
    page.keyboard.press("Escape")

    # Nothing is sent without consent.
    opener = page.locator(".kids-card").get_by_role("button", name="Send an enquiry", exact=True)
    opener.click()
    fill(page)
    page.get_by_role("button", name="Send enquiry", exact=True).click()
    assert page.get_by_role("checkbox").evaluate("(box) => !box.validity.valid")
    assert enquiries.count_documents({}) == 0

    # A failure keeps the answers and shows no receipt. The same form can then be sent again.
    page.get_by_label(CONSENT).check()
    page.route("**/api/bookings", lambda route: route.fulfill(
        status=503, json={"detail": "The studio is temporarily unavailable."}))
    page.get_by_role("button", name="Send enquiry", exact=True).click()
    expect(page.get_by_role("alert")).to_contain_text("temporarily unavailable")
    expect(page.get_by_label("Organisation name")).to_have_value("Example Kindergarten")
    expect(page.get_by_role("heading", name="Enquiry sent")).to_have_count(0)
    page.unroute("**/api/bookings")
    page.get_by_role("button", name="Send enquiry", exact=True).click()
    expect(page.get_by_role("heading", name="Enquiry sent")).to_be_visible(timeout=10000)
    receipt = page.get_by_role("status")
    expect(receipt).to_contain_text("Reference: IS-")
    expect(receipt).to_contain_text("Nothing is booked or held")

    [stored] = enquiries.find({})
    assert stored["event_type"] == "Illuminate Kids"
    assert stored["venue"] == "Example Kindergarten"
    assert stored["message"] == MESSAGE, stored["message"]
    assert stored["preferred_date"] == "2099-12-20"
    assert stored["consent"] is True

    # Closing returns to the button that opened the form, and opening it again starts afresh.
    page.get_by_role("button", name="Close", exact=True).click()
    expect(opener).to_be_focused()
    opener.click()
    expect(page.get_by_label("Organisation name")).to_have_value("")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)

    for width in (320, 390, 768, 1024, 1440):
        page.set_viewport_size({"width": width, "height": 844})
        assert not page.evaluate("document.documentElement.scrollWidth > innerWidth"), width

    # Staff find it in the inbox, marked as Kids.
    page.goto(BASE + "/studio")
    page.get_by_label("Staff email").fill("staff@example.test")
    page.get_by_label("Password").fill("browser-test-password")
    page.get_by_role("button", name="Sign in", exact=True).click()
    expect(page).to_have_url(BASE + "/studio/home")
    page.goto(f"{BASE}/studio/enquiries/{stored['_id']}")
    details = page.locator(".enquiry-details")
    expect(details).to_contain_text("Illuminate Kids")
    expect(details).to_contain_text("Approx. number of children: 45")

    assert not errors, errors
    browser.close()
print("Kids page: home page -> form -> consent -> failure and retry -> stored -> studio inbox")
