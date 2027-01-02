"""Persistence, consent, server state, OpenAI failures and policy regressions."""

import json
import re
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest

import db as db_module
import entry
from config import get_settings
from luma_policy import safe_reply, validate_reply
from server import create_app


@pytest.fixture(autouse=True)
def clear_limits():
    entry._buckets.clear()


def booking(**changes):
    return {
        "name": "Alex Example",
        "email": "alex@example.com",
        "event_type": "Wedding",
        "preferred_date": "2099-12-20",
        "collection": "signature",
        "consent": True,
        "request_id": str(uuid4()),
        **changes,
    }


async def create_session(state="collecting", **changes):
    session = {
        "_id": str(uuid4()),
        "booking_state": state,
        "history": [],
        "draft": {},
        "revision": 0,
        "expires_at": datetime.now(UTC).replace(tzinfo=None) + timedelta(days=1),
        **changes,
    }
    await db_module.get_database().luma_sessions.insert_one(session)
    return session


@pytest.mark.asyncio
async def test_booking_saved_once_and_pending(client):
    payload = booking()
    first = await client.post("/api/bookings", json=payload)
    second = await client.post("/api/bookings", json=payload)
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    assert first.json()["booking_state"] == "awaiting_studio_confirmation"
    assert await db_module.get_database().booking_requests.count_documents({}) == 1
    stored = await db_module.get_database().booking_requests.find_one({})
    assert stored["consent"] is True
    assert stored["email"] == payload["email"]


@pytest.mark.asyncio
async def test_kids_enquiry_reaches_the_studio_inbox_as_a_tentative_request(client):
    payload = booking(
        event_type="Illuminate Kids",
        collection="undecided",
        venue="Example Kindergarten",
        message="Organisation: Example Kindergarten\nApprox. number of children: 45",
    )
    response = await client.post("/api/bookings", json=payload)
    assert response.status_code == 201
    assert response.json()["booking_state"] == "awaiting_studio_confirmation"
    stored = await db_module.get_database().booking_requests.find_one({})
    assert stored["event_type"] == "Illuminate Kids"
    assert stored["message"] == payload["message"]
    assert stored["studio_status"] == "new"


def test_luma_cannot_suggest_a_kids_enquiry():
    assert entry.clean_draft({"event_type": "Illuminate Kids", "name": "Alex"}) == {"name": "Alex"}


@pytest.mark.asyncio
async def test_idempotency_cannot_overwrite(client):
    payload = booking()
    await client.post("/api/bookings", json=payload)
    response = await client.post("/api/bookings", json={**payload, "name": "Changed"})
    assert response.status_code == 409


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "changes",
    [
        {"consent": False},
        {"email": "bad"},
        {"name": "  "},
        {"preferred_date": "2000-01-01"},
        {"state": "confirmed"},
        {"collection": "made-up"},
        {"session_id": "bad"},
    ],
)
async def test_invalid_booking_not_saved(client, changes):
    response = await client.post("/api/bookings", json=booking(**changes))
    assert response.status_code == 422
    assert await db_module.get_database().booking_requests.count_documents({}) == 0


@pytest.mark.asyncio
async def test_booking_updates_server_session(client):
    session = await create_session(draft={"name": "Alex"})
    response = await client.post("/api/bookings", json=booking(session_id=session["_id"]))
    assert response.status_code == 201
    saved = await db_module.get_database().luma_sessions.find_one({"_id": session["_id"]})
    assert saved["booking_state"] == "awaiting_studio_confirmation"
    assert saved["draft"] == {}


@pytest.mark.asyncio
async def test_database_failure_does_not_claim_received(client, monkeypatch):
    def broken():
        raise RuntimeError("Database disconnected")

    monkeypatch.setattr(entry, "get_database", broken)
    assert (await client.post("/api/bookings", json=booking())).status_code == 503


@pytest.mark.asyncio
async def test_chat_requires_key(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "")
    get_settings.cache_clear()
    response = await client.post("/api/luma/chat", json={"message": "Hello"})
    assert response.status_code == 503


@pytest.mark.asyncio
async def test_openai_adapter_and_server_history(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    session = await create_session(
        history=[
            {"role": "user", "content": "I am Alex"},
            {"role": "assistant", "content": "What is your preferred date?"},
        ]
    )
    calls = []
    original = httpx.AsyncClient

    def respond(request):
        calls.append(request)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "reply": "Could you share your preferred date?",
                                    "draft": {"name": "Alex", "state": "confirmed"},
                                }
                            )
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(
        entry.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    response = await client.post(
        "/api/luma/chat", json={"message": "Next year", "session_id": session["_id"]}
    )
    assert response.status_code == 200
    assert response.json()["draft"] == {"name": "Alex"}
    assert response.json()["booking_state"] == "collecting"
    sent = json.loads(calls[0].content)
    assert sent["model"] == "gpt-6.2-sol"
    assert sent["reasoning_effort"] == "low"
    assert sent["messages"][1]["content"] == "I am Alex"
    assert calls[0].headers["authorization"] == "Bearer test-key"
    assert "test-key" not in response.text


@pytest.mark.asyncio
async def test_chat_creates_session_with_ttl(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()

    async def answer(_messages):
        return {"reply": "What are you planning?", "draft": {}}

    monkeypatch.setattr(entry, "generate", answer)
    response = await client.post("/api/luma/chat", json={"message": "Hello"})
    assert response.status_code == 200
    saved = await db_module.get_database().luma_sessions.find_one(
        {"_id": response.json()["session_id"]}
    )
    assert saved["history"][0]["content"] == "Hello"
    assert saved["expires_at"] > datetime.now(UTC).replace(tzinfo=None)


@pytest.mark.asyncio
async def test_bad_reply_regenerated_and_falls_back(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    calls = []

    async def unsafe(messages):
        calls.append(messages)
        return {"reply": "Your session is all set with retouched images", "draft": {}}

    monkeypatch.setattr(entry, "generate", unsafe)
    response = await client.post("/api/luma/chat", json={"message": "Book me now"})
    assert response.status_code == 200
    assert len(calls) == 2
    assert 'It used "retouched"' in calls[1][-1]["content"]
    assert validate_reply(response.json()["reply"], "collecting")
    assert response.json()["booking_state"] == "collecting"



@pytest.mark.asyncio
async def test_luma_retries_transient_provider_error_once(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    responses = []

    def respond(request):
        responses.append(request)
        if len(responses) == 1:
            return httpx.Response(503, json={"error": "temporary provider outage"})
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": json.dumps({
                "reply": "Which session type are you considering?",
                "draft": {},
            })}}]},
        )

    monkeypatch.setattr(
        entry.httpx, "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    result = await client.post("/api/luma/chat", json={"message": "Hello"})
    assert result.status_code == 200
    assert result.json()["reply"] == "Which session type are you considering?"
    assert len(responses) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("recovers", [True, False])
@pytest.mark.parametrize("content", [None, "", "not json", "[]"])
async def test_luma_recovers_from_an_unusable_provider_reply(
    client, monkeypatch, content, recovers
):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    responses = []

    def respond(request):
        responses.append(request)
        good = json.dumps({"reply": "Consent comes first."})
        text = good if recovers and len(responses) == 2 else content
        return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})

    monkeypatch.setattr(
        entry.httpx, "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    result = await client.post("/api/luma/chat", json={"message": "Hello", "surface": "kids"})
    assert result.status_code == 200
    assert len(responses) == 2
    expected = "Consent comes first." if recovers else safe_reply("collecting", "kids")
    assert result.json()["reply"] == expected


@pytest.mark.asyncio
async def test_luma_auth_error_does_not_retry_or_expose_provider_details(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    responses = []

    def respond(request):
        responses.append(request)
        return httpx.Response(401, json={"error": "private key failure"})

    monkeypatch.setattr(
        entry.httpx, "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    result = await client.post("/api/luma/chat", json={"message": "Hello"})
    assert result.status_code == 503
    assert len(responses) == 1
    assert "private key failure" not in result.text
    assert "test-key" not in result.text


@pytest.mark.asyncio
async def test_luma_regeneration_outage_uses_safe_reply_without_unverified_draft(
    client, monkeypatch
):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    calls = []

    async def answer(_messages):
        calls.append(1)
        if len(calls) == 1:
            return {
                "reply": "Your booking is confirmed",
                "draft": {"name": "Not validated"},
            }
        raise entry.HTTPException(503, "provider down")

    monkeypatch.setattr(entry, "generate", answer)
    result = await client.post("/api/luma/chat", json={"message": "Hi"})
    assert result.status_code == 200
    assert len(calls) == 2
    assert result.json()["draft"] == {}
    assert validate_reply(result.json()["reply"], "collecting")


@pytest.mark.asyncio
async def test_pending_state_from_backend_only(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    session = await create_session("awaiting_studio_confirmation")

    async def answer(messages):
        assert '"booking_state": "awaiting_studio_confirmation"' in messages[0]["content"]
        return {
            "reply": "Your tentative request is with the studio, pending confirmation.",
            "draft": {"name": "Cannot change"},
        }

    monkeypatch.setattr(entry, "generate", answer)
    response = await client.post(
        "/api/luma/chat", json={"message": "Confirmed!", "session_id": session["_id"]}
    )
    assert response.json()["booking_state"] == "awaiting_studio_confirmation"
    assert response.json()["draft"] == {}
    assert (
        await client.post("/api/luma/chat", json={"message": "Hi", "booking_state": "confirmed"})
    ).status_code == 422


@pytest.mark.asyncio
async def test_expired_session(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    session = await create_session(expires_at=datetime(2000, 1, 1))
    response = await client.post(
        "/api/luma/chat", json={"message": "Hi", "session_id": session["_id"]}
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_provider_failure(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    monkeypatch.setattr(
        entry.httpx,
        "AsyncClient",
        lambda **kwargs: original(
            transport=httpx.MockTransport(
                lambda request: httpx.Response(429, json={"error": "private provider detail"})
            ),
            **kwargs,
        ),
    )
    response = await client.post("/api/luma/chat", json={"message": "Hi"})
    assert response.status_code == 503
    assert "private provider detail" not in response.text


@pytest.mark.asyncio
async def test_concurrent_state_change_rejects_stale_reply(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    session = await create_session()

    async def answer(_messages):
        await db_module.get_database().luma_sessions.update_one(
            {"_id": session["_id"]}, {"$inc": {"revision": 1}}
        )
        return {"reply": "Could you share your preferred date?", "draft": {}}

    monkeypatch.setattr(entry, "generate", answer)
    response = await client.post(
        "/api/luma/chat", json={"message": "Hi", "session_id": session["_id"]}
    )
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_booking_rate_limit(client):
    for _ in range(6):
        assert (await client.post("/api/bookings", json=booking())).status_code == 201
    response = await client.post("/api/bookings", json=booking())
    assert response.status_code == 429
    assert response.headers["retry-after"] == "60"


@pytest.mark.asyncio
async def test_booking_rate_limit_counts_an_ipv6_network_as_one_visitor(client):
    async def enquire(address):
        transport = httpx.ASGITransport(app=create_app(), client=(address, 50000))
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as visitor:
            return (await visitor.post("/api/bookings", json=booking())).status_code

    statuses = [await enquire(f"2001:db8:1:2::{index:x}") for index in range(1, 8)]
    assert statuses == [201] * 6 + [429]
    assert await enquire("2001:db8:1:3::1") == 201


@pytest.mark.parametrize(
    "text",
    [
        "Professionally RETOUCHED images",
        "We can edit your gallery",
        "We enhance your appearance",
        "Skin smoothing",
        "Post-production",
        "Touch-ups",
        "Remove blemishes",
        "Digital alteration",
        "We can soften your features",
        "Filtered photos",
    ],
)
def test_image_policy_blocks_for_all_states(text):
    assert not validate_reply(text, "collecting")
    assert not validate_reply(text, "confirmed")


@pytest.mark.parametrize(
    "text",
    [
        "Your booking is confirmed",
        "Your session is all set",
        "You’re now booked in",
        "Everything is locked in",
        "We’ll see you on Saturday",
        "Your date has been reserved",
        "Your booking is complete",
    ],
)
def test_tentative_cannot_sound_confirmed(text):
    assert not validate_reply(text, "tentative_request")


@pytest.mark.parametrize(
    "text",
    [
        "Signature starts at $5,800",
        "Essentials is AUD 3200",
        "That would be 9,200 all up",
        "Around two thousand dollars",
        "The studio confirms pricing",
        "There is no booking fee",
        "I can't quote for that",
        "A deposit is needed",
    ],
)
def test_money_is_never_discussed_in_any_state(text):
    assert not validate_reply(text, "collecting")
    assert not validate_reply(f"{text}. Your request is tentative.", "tentative_request")
    assert not validate_reply(text, "confirmed")


@pytest.mark.parametrize(
    "text",
    [
        "The studio will go through that personally after reviewing your enquiry.",
        "Signature includes 600+ selected images and a second photographer.",
        "Every option starts switched off, and an enquiry is tentative until the studio confirms.",
    ],
)
def test_ordinary_answers_pass_the_money_rule(text):
    assert validate_reply(text, "collecting")


@pytest.mark.parametrize(
    "text",
    [
        "Alternatively, we could look at a sheltered spot.",
        "Your centre can tell you about alternative dates.",
        "Only children with the correct consent are photographed.",
        "You can get in touch with the studio directly.",
        "You can talk with the studio about another day.",
        "Once your enquiry is sent, the studio will be in touch.",
        "If you haven't received the details, ask your school.",
        "That's correct, we photograph births.",
        "Before your enquiry is sent, you can check it.",
    ],
)
def test_everyday_words_do_not_cost_a_good_answer(text):
    assert validate_reply(text, "collecting")
    assert validate_reply(text, "collecting", "kids")


@pytest.mark.parametrize(
    "text",
    [
        "We can correct your skin",
        "Colour corrections are included",
        "We never alter anyone",
        "Your enquiry is with the studio",
        "It's already with the team",
        "I've shared your details with the studio",
        "I've passed that on to the studio",
        "Once you are ready tell me, and I have sent your request",
        "Your enquiry was received",
        "We can correct colour in the selected images.",
        "We'll correct exposure for you",
        "Your photographer will correct it",
        "Once again your enquiry has been submitted to the studio.",
        "Before long your enquiry was sent",
    ],
)
def test_narrower_rules_still_catch_the_real_thing(text):
    assert not validate_reply(text, "collecting")


def test_luma_is_told_every_session_the_studio_offers():
    # Left out of the instructions, boudoir was turned away as something the studio does not do.
    offered = "boudoir maternity newborn birth headshots engagements events pets"
    for session in offered.split():
        assert session in entry.SYSTEM_PROMPT.lower()


@pytest.mark.asyncio
async def test_an_older_model_is_not_sent_the_thinking_setting(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4.1")
    get_settings.cache_clear()
    assert "reasoning_effort" not in entry.provider_request([])["json"]
    get_settings.cache_clear()


def test_safe_replies_pass_their_own_rules():
    for state in ("collecting", "awaiting_studio_confirmation"):
        assert validate_reply(safe_reply(state), state)


def test_no_assistant_is_told_a_price():
    for prompt in entry.PROMPTS.values():
        assert not re.search(r"\$|\bAUD\b|\d,\d{3}", prompt)


@pytest.mark.parametrize(
    "text",
    [
        "The organisation does not receive any commission from photo sales.",
        "Your club can use photo day for fundraising.",
        "Schools receive 10% back.",
        "The studio manages all photo processes after the shoot.",
    ],
)
def test_kids_luma_rejects_earnings_and_photo_processing(text):
    assert not validate_reply(text, "collecting", "kids")


def test_kids_luma_policy_keeps_ordinary_answers():
    assert validate_reply(safe_reply("collecting", "kids"), "collecting", "kids")
    assert validate_reply(
        "After photo day families get a private gallery.", "collecting", "kids"
    )
    # The studio's own collections include editorial commissions.
    assert validate_reply("Signature suits editorial commissions.", "collecting")
    assert not validate_reply("We never photoshop anyone.", "collecting")
    assert not validate_reply(
        "They do not discuss any changes to appearance after the session.", "collecting"
    )
    assert not validate_reply(
        "Flattering images without any changes to your skin.", "collecting"
    )
    assert not validate_reply("We avoid making a client look different.", "collecting")
    assert validate_reply("We capture your natural appearance.", "collecting")
    assert validate_reply("You can change your preferred date.", "collecting")


async def test_kids_luma_falls_back_to_its_own_reply(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()

    async def generate(messages):
        return {"reply": "Your school does not receive a commission.", "draft": {}}

    monkeypatch.setattr(entry, "generate", generate)
    response = await client.post(
        "/api/luma/chat", json={"message": "Do we earn a commission?", "surface": "kids"}
    )
    assert response.json()["reply"] == safe_reply("collecting", "kids")


@pytest.mark.asyncio
async def test_kids_luma_is_a_separate_assistant(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    prompts = []

    async def answer(messages):
        prompts.append(messages[0]["content"])
        return {"reply": "Consent comes first.", "draft": {"name": "Alex", "message": "Kids"}}

    monkeypatch.setattr(entry, "generate", answer)
    kids = await client.post("/api/luma/chat", json={"message": "Hello", "surface": "kids"})
    assert kids.status_code == 200
    assert prompts[-1].startswith(entry.KIDS_SYSTEM_PROMPT)
    assert kids.json()["draft"] == {}
    saved = await db_module.get_database().luma_sessions.find_one({"surface": "kids"})
    assert saved["draft"] == {}

    # Neither assistant can continue the other's conversation, and nothing reaches the model.
    crossed = await client.post(
        "/api/luma/chat", json={"message": "Hi", "session_id": kids.json()["session_id"]}
    )
    earlier = await create_session()
    crossed_back = await client.post(
        "/api/luma/chat",
        json={"message": "Hi", "session_id": earlier["_id"], "surface": "kids"},
    )
    assert crossed.status_code == crossed_back.status_code == 404
    assert len(prompts) == 1

    # A conversation from before this change has no surface, and still works.
    studio = await client.post(
        "/api/luma/chat", json={"message": "Hi", "session_id": earlier["_id"]}
    )
    assert studio.status_code == 200
    assert prompts[-1].startswith(entry.SYSTEM_PROMPT)
    unknown = await client.post("/api/luma/chat", json={"message": "Hi", "surface": "admin"})
    assert unknown.status_code == 422


def test_approved_examples():
    assert validate_reply(
        "Selected images capture you naturally, straight out of camera.", "collecting"
    )
    assert validate_reply(
        "Your tentative request is with the lead photographer.", "tentative_request"
    )
    assert not validate_reply("Thank you!", "tentative_request")
    assert not validate_reply("I have sent your request to the studio.", "collecting")
    assert validate_reply("Your booking is confirmed.", "confirmed")


@pytest.mark.asyncio
async def test_optional_email_alert_deduplicated(client, monkeypatch):
    import notifications

    monkeypatch.setenv("RESEND_API_KEY", "test-resend-key")
    monkeypatch.setenv("BOOKING_FROM_EMAIL", "studio@example.com")
    monkeypatch.setenv("BOOKING_NOTIFICATION_EMAIL", "owner@example.com")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(200, json={"id": "email-1"})

    monkeypatch.setattr(
        notifications.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    payload = booking()
    assert (await client.post("/api/bookings", json=payload)).status_code == 201
    assert (await client.post("/api/bookings", json=payload)).status_code == 201
    assert len(calls) == 1
    email = json.loads(calls[0].content)
    assert email["to"] == ["owner@example.com"]
    assert email["reply_to"] == "alex@example.com"
    assert "pending studio confirmation" in email["text"]
    saved = await db_module.get_database().booking_requests.find_one({})
    assert saved["notification_state"] == "sent"


@pytest.mark.asyncio
async def test_email_failure_preserves_enquiry(client, monkeypatch):
    import notifications

    monkeypatch.setenv("RESEND_API_KEY", "test-resend-key")
    monkeypatch.setenv("BOOKING_FROM_EMAIL", "studio@example.com")
    monkeypatch.setenv("BOOKING_NOTIFICATION_EMAIL", "owner@example.com")
    get_settings.cache_clear()
    original = httpx.AsyncClient
    monkeypatch.setattr(
        notifications.httpx,
        "AsyncClient",
        lambda **kwargs: original(
            transport=httpx.MockTransport(lambda request: httpx.Response(503)), **kwargs
        ),
    )
    response = await client.post("/api/bookings", json=booking())
    assert response.status_code == 201
    saved = await db_module.get_database().booking_requests.find_one({})
    assert saved["notification_state"] == "failed"
    assert saved["state"] == "awaiting_studio_confirmation"


# ---- Streamed replies ------------------------------------------------------

STREAM = {"accept": "text/event-stream"}


def provider_stream(*pieces):
    chunks = [{"choices": [{"delta": {"role": "assistant", "content": ""}}]}]
    chunks += [{"choices": [{"delta": {"content": piece}}]} for piece in pieces]
    chunks += [{"choices": [{"delta": {}, "finish_reason": "stop"}]}, {"choices": []}]
    body = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"
    return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})


def provider_answer(reply):
    content = json.dumps({"reply": reply})
    return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})


def use_provider(monkeypatch, *responses):
    """The provider gives these responses in turn. Returns the requests it was sent."""
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    original, requests, waiting = httpx.AsyncClient, [], list(responses)

    def respond(request):
        requests.append(json.loads(request.content))
        return waiting.pop(0)

    monkeypatch.setattr(
        entry.httpx, "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs),
    )
    return requests


def events_in(response):
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "no-transform" in response.headers["cache-control"]
    return [json.loads(block.removeprefix("data: ")) for block in response.text.split("\n\n")[:-1]]


async def ask(client, message="Hello", **body):
    return await client.post("/api/luma/chat", json={"message": message, **body}, headers=STREAM)


@pytest.mark.asyncio
async def test_a_reply_is_streamed_in_approved_sentences_and_saved(client, monkeypatch):
    content = json.dumps(
        {
            "reply": "Lovely “news”! Which \"date\" suits you?\nTake your time.",
            "draft": {"name": "Alex"},
        }
    )
    # Small pieces, so escapes, words and the JSON itself are cut anywhere.
    requests = use_provider(
        monkeypatch, provider_stream(*[content[i:i + 3] for i in range(0, len(content), 3)])
    )
    events = events_in(await ask(client))
    assert requests[0]["stream"] is True
    assert [e["type"] for e in events] == ["delta", "delta", "done"]
    assert events[0]["text"] == "Lovely “news”!"
    done = events[-1]
    assert done["reply"].startswith("".join(e["text"] for e in events[:-1]))
    assert done["draft"] == {"name": "Alex"} and done["booking_state"] == "collecting"
    stored = await db_module.get_database().luma_sessions.find_one({"_id": done["session_id"]})
    assert stored["history"][-1] == {"role": "assistant", "content": done["reply"]}
    assert stored["revision"] == 1


@pytest.mark.asyncio
async def test_a_streamed_sentence_that_breaks_policy_never_leaves_the_server(client, monkeypatch):
    bad = json.dumps({"reply": "Happy to help. Signature costs $4,200. Shall we begin?"})
    requests = use_provider(
        monkeypatch, provider_stream(*bad), provider_answer("Happy to help. Which date suits?")
    )
    response = await ask(client)
    events = events_in(response)
    assert "4,200" not in response.text and "costs" not in response.text
    assert [e.get("text") for e in events[:-1]] == ["Happy to help."]
    assert events[-1]["type"] == "done"
    assert events[-1]["reply"] == "Happy to help. Which date suits?"
    assert len(requests) == 2 and "stream" not in requests[1]


@pytest.mark.asyncio
async def test_a_pending_enquiry_is_not_streamed_until_the_reply_says_it_is_pending(
    client, monkeypatch
):
    session = await create_session("awaiting_studio_confirmation")
    reply = "Thank you, Alex. Your tentative request is with the studio. They will be in touch."
    use_provider(monkeypatch, provider_stream(*json.dumps({"reply": reply})))
    events = events_in(await ask(client, session_id=session["_id"]))
    assert events[0]["text"] == "Thank you, Alex. Your tentative request is with the studio."
    assert events[-1]["reply"] == reply


@pytest.mark.asyncio
@pytest.mark.parametrize("pieces", [["not json"], ['{"reply": "Hello the'], []])
async def test_an_unusable_stream_is_tried_again_then_answered_safely(client, monkeypatch, pieces):
    use_provider(monkeypatch, provider_stream(*pieces), provider_answer(""))
    events = events_in(await ask(client, surface="kids"))
    assert [e["type"] for e in events] == ["done"]
    assert events[0]["reply"] == safe_reply("collecting", "kids")


@pytest.mark.asyncio
async def test_a_stream_retries_a_passing_fault(client, monkeypatch):
    good = provider_stream(json.dumps({"reply": "Which date suits?"}))
    use_provider(monkeypatch, httpx.Response(503), good)
    assert events_in(await ask(client))[-1]["reply"] == "Which date suits?"


@pytest.mark.asyncio
async def test_a_model_that_cannot_stream_is_asked_for_the_whole_reply(client, monkeypatch):
    requests = use_provider(
        monkeypatch, httpx.Response(400, json={"error": "private"}), provider_answer("Hello there.")
    )
    assert events_in(await ask(client))[-1]["reply"] == "Hello there."
    assert "stream" not in requests[1]


@pytest.mark.asyncio
async def test_a_failed_stream_says_so_without_provider_details(client, monkeypatch):
    use_provider(monkeypatch, httpx.Response(401, json={"error": "private key failure"}))
    response = await ask(client)
    assert events_in(response) == [
        {"type": "error", "status": 503, "detail": entry.LUMA_UNAVAILABLE}
    ]
    assert "private" not in response.text
    saved = await db_module.get_database().luma_sessions.find_one({})
    assert saved["history"] == [] and saved["revision"] == 0


@pytest.mark.asyncio
async def test_a_conversation_changed_during_a_stream_ends_in_an_error(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    get_settings.cache_clear()
    session = await create_session()

    async def stream(_messages):
        await db_module.get_database().luma_sessions.update_one(
            {"_id": session["_id"]}, {"$inc": {"revision": 1}}
        )
        yield {"reply": "Which date suits?", "draft": {}}

    monkeypatch.setattr(entry, "generate_stream", stream)
    events = events_in(await ask(client, session_id=session["_id"]))
    assert [(e["type"], e["status"]) for e in events] == [("error", 409)]


@pytest.mark.asyncio
async def test_a_request_refused_before_the_stream_is_an_ordinary_error(client, monkeypatch):
    use_provider(monkeypatch)
    response = await ask(client, session_id=str(uuid4()))
    assert response.status_code == 404 and response.json()["detail"] == entry.SESSION_EXPIRED


@pytest.mark.parametrize(
    "text",
    ["I am an AI assistant.", "This is powered by OpenAI.", "I'm only a language model.",
     "I'm a chatbot.", "I'm a real person.", "I am human.", "Yes, I’m actually a human being."],
)
def test_luma_neither_mentions_its_technology_nor_passes_for_a_person(text):
    assert not validate_reply(text, "collecting")
    assert not validate_reply(text, "collecting", "kids")


def test_luma_can_say_honestly_what_it_is():
    text = "I'm the studio's digital assistant, not a person. You can reach the team by email."
    assert validate_reply(text, "collecting") and validate_reply(text, "collecting", "kids")
    for prompt in entry.PROMPTS.values():
        assert "digital assistant, not a person" in prompt
