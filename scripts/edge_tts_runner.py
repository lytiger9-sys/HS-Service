import argparse
import asyncio
import json
import os
import tempfile
from pathlib import Path

from edge_tts.communicate import Communicate
from edge_tts.voices import list_voices as edge_list_voices


async def synthesize(text, voice):
    communicate = Communicate(text, voice)
    fd, path = tempfile.mkstemp(suffix=".mp3")
    os.close(fd)
    try:
        await communicate.save(path)
        print(Path(path).read_bytes().hex())
    finally:
        Path(path).unlink(missing_ok=True)


async def print_voices():
    print(json.dumps(await edge_list_voices(), ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["synthesize", "voices"])
    parser.add_argument("--text", default="")
    parser.add_argument("--voice", default="ko-KR-SunHiNeural")
    args = parser.parse_args()
    if args.action == "voices":
        asyncio.run(print_voices())
    else:
        asyncio.run(synthesize(args.text, args.voice))


if __name__ == "__main__":
    main()
