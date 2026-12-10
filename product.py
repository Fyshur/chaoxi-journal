"""Identity embedded in this edition, independent of its executable's filename."""
import json
from pathlib import Path

PRODUCT = json.loads(Path(__file__).with_name("product.json").read_text(encoding="utf-8"))
