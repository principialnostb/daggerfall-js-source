import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw

from helbenar_surfaces import extend_edges
from helbenar_porch import ivy_texture


class ElevationPaddingTest(unittest.TestCase):
    def test_only_the_exterior_studio_background_is_replaced(self):
        studio, wood = (212, 212, 212), (90, 51, 24)
        source = Image.new("RGB", (40, 32), studio)
        draw = ImageDraw.Draw(source)
        draw.rectangle((8, 8, 31, 23), fill=wood)
        draw.rectangle((18, 14, 21, 17), fill=studio)
        result = extend_edges(source, "front")
        for point in [(0, 0), (39, 31), (6, 16), (34, 16)]:
            self.assertEqual(result.getpixel(point), wood)
        self.assertEqual(result.getpixel((20, 15)), studio)

    def test_isolated_shutter_pigment_cannot_seed_a_square_in_the_ivy(self):
        source = Image.new("RGB", (1024, 1024), (68, 46, 27))
        source.putpixel((360, 633), (29, 24, 11))
        ImageDraw.Draw(source).rectangle((343, 647, 351, 654), fill=(54, 74, 31))
        with TemporaryDirectory() as folder:
            source.save(Path(folder) / "front.png")
            alpha = ivy_texture(Path(folder)).getchannel("A")
        self.assertEqual(alpha.crop((358, 631, 363, 636)).getextrema(), (0, 0))
        self.assertEqual(alpha.getpixel((348, 650)), 255)
