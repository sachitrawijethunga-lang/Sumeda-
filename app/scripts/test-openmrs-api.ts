import https from 'https';
import http from 'http';

function makeRequest(
  url: string,
  options: any = {},
  body?: string
): Promise<any> {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const reqOptions = {
      ...options,
      headers: {
        ...options.headers,
        'Content-Type': 'application/json',
        ...(options.auth
          ? { Authorization: `Basic ${Buffer.from(`${options.auth.username}:${options.auth.password}`).toString('base64')}` }
          : {}),
      },
    };

    console.log(`[HTTP] ${options.method || 'GET'} ${url}`);
    console.log('[AUTH]', options.auth ? `${options.auth.username}:***` : 'none');

    const req = protocol.request(url, reqOptions, (res) => {
      console.log(`[RESPONSE] Status: ${res.statusCode}`);
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode,
            data: data ? JSON.parse(data) : data,
            headers: res.headers,
          });
        } catch (e) {
          resolve({ status: res.statusCode, data });
        }
      });
    });

    req.on('error', (err) => {
      console.log('[ERROR]', err.message);
      reject(err);
    });
    
    if (body) {
      console.log('[BODY]', body.substring(0, 200));
      req.write(body);
    }
    req.end();
  });
}

async function test() {
  console.log('=== Testing OpenMRS API Connectivity ===\n');
  const username = process.env.OPENMRS_API_USERNAME;
  const password = process.env.OPENMRS_API_PASSWORD;
  if (!username || !password) {
    throw new Error('OPENMRS_API_USERNAME and OPENMRS_API_PASSWORD are required.');
  }

  try {
    console.log('Test 1: Simple GET request (no auth)');
    const result1 = await makeRequest('http://openmrs:8080/openmrs/ws/rest/v1/session');
    console.log('→ Result status:', result1.status);
    console.log('→ Data sample:', JSON.stringify(result1.data).substring(0, 100));
    
    console.log('\n\nTest 2: Authenticated request');
    const result2 = await makeRequest('http://openmrs:8080/openmrs/ws/rest/v1/concept?limit=1', {
      auth: { username, password },
    });
    console.log('→ Result status:', result2.status);
    console.log('→ TotalCount:', result2.data?.totalCount);
    console.log('→ Data sample:', JSON.stringify(result2.data?.results?.slice(0, 1)).substring(0, 100));
    
  } catch (error: any) {
    console.error('\n!!! ERROR !!!', error.message);
  }
}

test();
