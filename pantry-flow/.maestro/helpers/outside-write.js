// Another device adds a shopping row (KAN-135). The proxy answers once the row exists.
// Maestro refuses a POST without a body; the proxy ignores this fixed empty one.
var response = http.post('http://127.0.0.1:54329/__test/outside-write', { body: '{}' });
if (!response.ok) throw new Error('The outside write failed: ' + response.status);
