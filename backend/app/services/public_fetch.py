"""Bounded public HTTP downloads with DNS pinning and redirect revalidation."""
import http.client
import ipaddress
import socket
import ssl
from urllib.parse import urlsplit, urljoin

MAX_BYTES = 20 * 1024 * 1024


def public_target(url):
    parsed = urlsplit(url)
    if parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Import requires a public HTTP or HTTPS URL without credentials.')
    port = parsed.port or (443 if parsed.scheme == 'https' else 80)
    if port not in {80, 443}:
        raise ValueError('Only standard HTTP and HTTPS ports are supported.')
    try:
        addresses = socket.getaddrinfo(parsed.hostname, port, type=socket.SOCK_STREAM)
    except OSError as error:
        raise ValueError('Could not resolve the public source hostname.') from error
    for result in addresses:
        address = ipaddress.ip_address(result[4][0])
        if not address.is_global or (address.version == 6 and address.ipv4_mapped and not address.ipv4_mapped.is_global):
            raise ValueError('Private, local, and reserved network destinations cannot be imported.')
    if not addresses:
        raise ValueError('No public address found.')
    return parsed, port, addresses[0][4][0]


def fetch_public_url(url):
    for _ in range(6):
        parsed, port, address = public_target(url)
        connection = http.client.HTTPConnection(parsed.hostname, port, timeout=30)
        try:
            # Connect to the validated numeric address, never resolve the hostname again.
            sock = socket.create_connection((address, port), timeout=30)
            connection.sock = sock
            if parsed.scheme == 'https':
                connection.sock = ssl.create_default_context().wrap_socket(sock, server_hostname=parsed.hostname)
            path = parsed.path or '/'
            if parsed.query:
                path += '?' + parsed.query
            connection.request('GET', path, headers={'User-Agent': 'ResearchOS/1.0', 'Accept-Encoding': 'identity'})
            response = connection.getresponse()
            if response.status in {301, 302, 303, 307, 308}:
                location = response.getheader('Location')
                if not location:
                    raise ValueError('Source returned an invalid redirect.')
                url = urljoin(url, location)
                continue
            if response.status != 200:
                raise ValueError(f'Failed to fetch source (HTTP {response.status}).')
            data = response.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise ValueError('Imported source exceeds the 20 MB limit.')
            return data, (response.getheader('Content-Type') or '').lower()
        finally:
            connection.close()
    raise ValueError('Source exceeded the redirect limit.')
