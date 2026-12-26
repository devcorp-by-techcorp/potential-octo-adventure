"""Reading Luma's reply while the provider is still writing it, and sending it on as events."""

import json
import re

# The provider writes one JSON object. This finds the text of "reply" in it, finished or not.
# Escaped quotes in other values are written \", so they cannot start a match.
_REPLY = re.compile(
    r'"reply"\s*:\s*"((?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*)'
)
# A sentence has ended only once something follows its full stop: "$1." may become "$1.50".
_SENTENCE_END = re.compile(r"[.!?][\"'’”)\]]*(?=\s)|\n")


def partial_reply(content: str) -> str:
    """The reply so far, from an unfinished JSON object."""
    match = _REPLY.search(content)
    return json.loads(f'"{match[1]}"', strict=False) if match else ""


def finished_sentences(text: str) -> str:
    """The text up to the end of its last finished sentence."""
    ends = [match.end() for match in _SENTENCE_END.finditer(text)]
    return text[: ends[-1]] if ends else ""


def event(kind: str, **data) -> str:
    """One server-sent event. ASCII only, so no character is ever split between two chunks."""
    return f"data: {json.dumps({'type': kind, **data})}\n\n"
