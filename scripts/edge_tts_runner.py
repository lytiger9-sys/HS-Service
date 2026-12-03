import argparse
import asyncio
import json
import sys

from edge_tts.communicate import Communicate
from edge_tts.voices import list_voices as edge_list_voices


async def synthesize(text, voice):
    communicate = Communicate(text, voice)
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            data = chunk["data"]
            if isinstance(data, int):
                data = bytes([data])
            else:
                data = bytes(data)
            sys.stdout.buffer.write(data)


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
