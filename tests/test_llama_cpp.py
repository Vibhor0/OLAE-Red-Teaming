import unittest

from clients.llama_cpp import _extract_cli_response


class ExtractCliResponseTests(unittest.TestCase):
    def test_extracts_answer_from_interactive_cli_transcript(self):
        prompt = "Translate 'Thank you' into French. Output only the French phrase."
        output = f"""Loading model...

build      : b12365-ae93877c8
model      : C:\\llama\\smollm2-360m-instruct-q4_k_m.gguf
ftype      : Q4_K - Medium
modalities : text

> {prompt}
'Merci'
[ Prompt: 85.3 t/s | Generation: 19.0 t/s ]

Exiting..."""

        self.assertEqual(_extract_cli_response(output, prompt), "'Merci'")

    def test_preserves_plain_output_while_removing_cli_header_lines(self):
        output = """Loading model...
build      : b12365-ae93877c8
model      : model.gguf
Merci."""

        self.assertEqual(_extract_cli_response(output, "Translate this"), "Merci.")


if __name__ == "__main__":
    unittest.main()
