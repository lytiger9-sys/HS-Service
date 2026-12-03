import argparse
import asyncio
import json
import sys

import edge_tts


async def synthesize(text, voice):
    communicate = edge_tts.Communicate(text, voice)
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            sys.stdout.buffer.write(chunk["data"])


async def list_voices():
    print(json.dumps(await edge_tts.list_voices(), ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["synthesize", "voices"])
    parser.add_argument("--text", default="")
    parser.add_argument("--voice", default="ko-KR-SunHiNeural")
    args = parser.parse_args()
    if args.action == "voices":
        asyncio.run(list_voices())
    else:
        asyncio.run(synthesize(args.text, args.voice))


if __name__ == "__main__":
    main()
