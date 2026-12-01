// Another device adds a shopping row (KAN-135). The proxy answers once the row exists.
var response = http.post('http://127.0.0.1:54329/__test/outside-write');
if (!response.ok) throw new Error('The outside write failed: ' + response.status);
