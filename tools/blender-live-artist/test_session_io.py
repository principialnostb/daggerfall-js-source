"""Regression tests for importing a rotated reference and failing Blender startup."""
import base64
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

import server
import session


class SessionIOTest(unittest.TestCase):
    def test_reference_and_preview_use_display_orientation(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "rotated-cmyk.jpg"
            exif = Image.Exif()
            exif[274] = 6
            Image.new("CMYK", (40, 18)).save(path, exif=exif)
            with patch.object(server, "endpoint", {"workspace": tmp}):
                result = server.reference({"file": str(path)})
                raw = server.load_image(result["image_id"])
            self.assertEqual(result["dimensions"], [18, 40])
            preview = base64.b64decode(result["images"][0]["data"])
            for data in (raw, preview):
                with Image.open(BytesIO(data)) as image:
                    self.assertEqual(image.size, (18, 40))
                    self.assertIsNone(image.getexif().get(274))

    def test_timed_out_startup_stops_new_process_and_keeps_previous_default(self):
        with TemporaryDirectory() as tmp:
            lab, private = Path(tmp) / "lab", Path(tmp) / "private"
            private.mkdir()
            old = private / "current.json"
            old.write_text("previous")
            with (patch.object(session, "LAB", lab), patch.object(session, "PRIVATE", private),
                  patch.object(session, "executable", return_value=Path(__file__)),
                  patch.object(session.subprocess, "Popen") as spawn,
                  patch.object(session, "request", side_effect=ConnectionRefusedError) as ping,
                  patch.object(session.time, "monotonic", side_effect=[100, 101, 161]),
                  patch.object(session.time, "sleep")):
                process = spawn.return_value
                process.poll.return_value = None
                with self.assertRaisesRegex(RuntimeError, "60 seconds"):
                    session.start(None)
                process.terminate.assert_called_once()
                process.wait.assert_called_once()
                self.assertEqual(ping.call_count, 1)
            self.assertEqual(old.read_text(), "previous")
