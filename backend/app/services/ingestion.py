"""Load only authorized S3 keys from our database, render every PDF page."""
import os

import pymupdf

from app.db import aws_client

MAX_BYTES = 50 * 1024 * 1024
MAX_PAGES = 500


def load_pdf(object_key):
    # No user/model URI is accepted. object_key comes from a material row.
    response = aws_client('s3').get_object(Bucket=os.environ['MATERIALS_BUCKET'], Key=object_key)
    if response.get('ContentLength', 0) > MAX_BYTES:
        raise ValueError('PDF exceeds the 50 MiB limit.')
    data = response['Body'].read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES or not data.startswith(b'%PDF-'):
        raise ValueError('Stored material is not an eligible PDF.')
    document = pymupdf.open(stream=data, filetype='pdf')
    if document.needs_pass or not 0 < len(document) <= MAX_PAGES:
        document.close()
        raise ValueError('PDF must be unencrypted and contain 1 to 500 pages.')
    return document


def page_input(document, number):
    page = document[number - 1]
    text = page.get_text('text', sort=True)
    # Scale diagrams/equations/scans into a <=1800px image, within Converse limits.
    scale = min(2.5, 1800 / max(page.rect.width, page.rect.height))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    image = pix.tobytes('png')
    if len(image) > 3750000:
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale * .7, scale * .7), alpha=False)
        image = pix.tobytes('png')
    if len(image) > 3750000:
        raise ValueError(f'Page {number} image is too complex; split or simplify this PDF.')
    return text, image
