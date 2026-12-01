import assert from 'node:assert/strict';
import {test} from 'node:test';
import {oauthRejection} from '../src/lib/fortnox/oauth-rejection.ts';

test('callback returns actionable categories without forwarding provider details', () => {
  assert.equal(oauthRejection('invalid_scope', null), 'oauth_scope');
  assert.equal(oauthRejection('invalid_request', 'RedirectURI is missing or mismatch'), 'oauth_redirect');
  assert.equal(oauthRejection('access_denied', 'Resource owner does not have enough licenses'), 'oauth_license');
  assert.equal(oauthRejection('unauthorized_client', null), 'oauth_client');
  assert.equal(oauthRejection('access_denied', null), 'cancelled');
  assert.equal(oauthRejection('unrecognized', 'private provider detail'), 'oauth_authorization');
});
