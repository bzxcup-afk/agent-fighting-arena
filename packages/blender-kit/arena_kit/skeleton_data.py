import json
import os

KIT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(KIT_DIR, 'skeleton.json'), encoding='utf-8') as fh:
    SKELETON = json.load(fh)
