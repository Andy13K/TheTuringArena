import os
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from prompts import MASTER_SYSTEM_PROMPT, build_player_prompt

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = "llama-3.3-70b-versatile"

app = FastAPI(title="The Turing Arena API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    api_key: str | None = None
    messages: list[dict[str, str]]
    temperature: float = 0.75
    max_tokens: int = 380


class PlayerRequest(BaseModel):
    api_key: str | None = None
    profile: dict[str, Any]
    topic: dict[str, Any]
    style_summary: str
    transcript: str


def resolve_key(incoming: str | None) -> str:
    key = incoming or os.getenv("GROQ_API_KEY", "")
    if not key:
        raise HTTPException(status_code=400, detail="Falta GROQ_API_KEY o api_key en la solicitud.")
    return key


async def groq_chat(api_key: str, messages: list[dict[str, str]], temperature: float, max_tokens: int) -> str:
    async with httpx.AsyncClient(timeout=40) as client:
        response = await client.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": MODEL,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
        )

    if response.status_code >= 400:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    data = response.json()
    return str(data["choices"][0]["message"]["content"]).strip()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/master")
async def master(request: ChatRequest) -> dict[str, str]:
    content = await groq_chat(
        resolve_key(request.api_key),
        [{"role": "system", "content": MASTER_SYSTEM_PROMPT}, *request.messages],
        request.temperature,
        request.max_tokens,
    )
    return {"content": content}


@app.post("/player")
async def player(request: PlayerRequest) -> dict[str, str]:
    prompt = build_player_prompt(request.profile, request.topic, request.style_summary)
    content = await groq_chat(
        resolve_key(request.api_key),
        [
            {"role": "system", "content": prompt},
            {"role": "user", "content": request.transcript},
        ],
        0.85,
        180,
    )
    return {"content": content}
