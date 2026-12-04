"""Pack Pixal outfit DDS files with the existing BC encoder and full mip chains."""
from pathlib import Path
import sys
from compressBarbarian import encode

for directory in sys.argv[1:]:
    for path in Path(directory).glob('pixal_*.dds'):
        if path.read_bytes()[84:88] in (b'DXT1', b'DXT5'):
            continue
        tmp = path.with_suffix('.packed')
        encode(path, tmp, 'clumps' in path.name, separate_alpha='clumps' in path.name)
        tmp.replace(path)
