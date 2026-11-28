"""One Sarvam chat completion call. Reads SARVAM_API_KEY from the environment or .env."""
import os
from pathlib import Path

from sarvamai import SarvamAI

# Load .env into the environment without extra dependencies (existing variables win).
env_file = Path(__file__).with_name(".env")
if env_file.exists():
    for line in env_file.read_text().splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() and not line.lstrip().startswith("#"):
            os.environ.setdefault(name.strip(), value.strip())

api_key = os.environ.get("SARVAM_API_KEY")
if not api_key:
    raise SystemExit("SARVAM_API_KEY is not set. Add it to .env first.")

client = SarvamAI(api_subscription_key=api_key)
response = client.chat.completions(
    model="sarvam-105b-conversations",
    messages=[{"role": "user", "content": "Say namaste and introduce yourself in one sentence."}],
)
print(response.choices[0].message.content)
