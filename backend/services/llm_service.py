from openai import OpenAI
import os
import json
from dotenv import load_dotenv

load_dotenv()

# FOR AI CLASSIFICATION AND ENRICHMENT
# client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

# For Deterministic way, testing
client = None

def get_client():
    global client
    if client is None:
        client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    return client

# -------------------------
# LLM USAGE TRACKING
# -------------------------
LLM_USAGE = {
    "calls": 0,
    "prompt_tokens": 0,
    "completion_tokens": 0,
    "total_tokens": 0,
    "estimated_cost": 0.0
}

# GPT-4o-mini approximate pricing
INPUT_COST_PER_1K = 0.00015
OUTPUT_COST_PER_1K = 0.00060


LLM_CACHE = {}


# -------------------------
# COST ESTIMATION
# -------------------------
def estimate_cost(prompt_tokens: int, completion_tokens: int):
    input_cost = (prompt_tokens / 1000) * INPUT_COST_PER_1K
    output_cost = (completion_tokens / 1000) * OUTPUT_COST_PER_1K
    return input_cost + output_cost


# -------------------------
# STATS ENDPOINT SUPPORT
# -------------------------
def get_llm_stats():
    return {
        "usage": LLM_USAGE,
        "estimated_cost_usd": round(LLM_USAGE["estimated_cost"], 6)
    }


# -------------------------
# MAIN CLASSIFICATION
# -------------------------
def classify_subject(name: str):

    global LLM_USAGE

    # optional cache (saves money)
    if name in LLM_CACHE:
        return LLM_CACHE[name]

    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {
                "role": "system",
                "content": (
                    "Return ONLY valid JSON with keys: "
                    "specializations, room_tags, subject_type"
                )
            },
            {
                "role": "user",
                "content": f"Classify this subject: {name}"
            }
        ],
        temperature=0
    )

    # -------------------------
    # TRACK USAGE
    # -------------------------
    if response.usage:
        LLM_USAGE["calls"] += 1
        LLM_USAGE["prompt_tokens"] += response.usage.prompt_tokens
        LLM_USAGE["completion_tokens"] += response.usage.completion_tokens
        LLM_USAGE["total_tokens"] += response.usage.total_tokens

        cost = estimate_cost(
            response.usage.prompt_tokens,
            response.usage.completion_tokens
        )

        LLM_USAGE["estimated_cost"] += cost

    # -------------------------
    # PARSE RESPONSE
    # -------------------------
    text = response.choices[0].message.content
    result = json.loads(text)

    # cache it
    LLM_CACHE[name] = result

    return result