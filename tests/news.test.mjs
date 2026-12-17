import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clusterStories, localQuery, placeFromAddress, nominatimUrl, gdeltUrl} from '../src/news.js';

test('stories about the same event are grouped and ranked by outlet count', () => {
  const articles = [
    {title: 'Tornado warning issued for Calloway County tonight', url: 'a', domain: 'one.com', seendate: '20261217T100000Z'},
    {title: 'Tornado warning issued for Calloway County this evening', url: 'b', domain: 'two.com', seendate: '20261217T090000Z'},
    {title: 'Tornado warning issued for Calloway County overnight', url: 'c', domain: 'one.com', seendate: '20261217T080000Z'},
    {title: 'Local school board approves new bus routes', url: 'd', domain: 'three.com', seendate: '20261217T110000Z'},
  ];
  const top = clusterStories(articles, {limit: 5});
  assert.equal(top.length, 2);
  assert.equal(top[0].outlets, 2);
  assert.deepEqual(top[0].domains, ['one.com', 'two.com']);
  assert.equal(top[1].title, 'Local school board approves new bus routes');
});

test('limit is respected and empty or untitled items are ignored', () => {
  const articles = [{title: null}, {}, null, {title: 'alpha bravo charlie', domain: 'x.com'}, {title: 'delta echo foxtrot', domain: 'y.com'}];
  assert.equal(clusterStories(articles, {limit: 1}).length, 1);
  assert.deepEqual(clusterStories(undefined), []);
});

test('local query names the city and county and asks for weather words', () => {
  const q = localQuery({city: 'Murray', county: 'Calloway County', state: 'Kentucky'});
  assert.match(q, /"Murray" OR "Calloway County"/);
  assert.match(q, /weather/);
  assert.equal(localQuery({city: '', county: '', state: ''}), '');
  assert.match(localQuery({state: 'Kentucky'}), /"Kentucky"/);
});

test('place comes from the address with city, then town or village, and falls back to county', () => {
  assert.deepEqual(placeFromAddress({town: 'Paris', county: 'Bourbon County', state: 'Kentucky'}).city, 'Paris');
  assert.equal(placeFromAddress({county: 'Bourbon County'}).label, 'Bourbon County');
  assert.equal(placeFromAddress({}).label, 'your area');
});

test('coordinates sent to the lookup are rounded to three decimals', () => {
  const url = nominatimUrl(36.6123456, -88.3123456);
  assert.match(url, /lat=36\.612&lon=-88\.312/);
});

test('GDELT url encodes the query and sets the window', () => {
  const url = gdeltUrl('"Murray" OR "Kentucky"', 3, 25);
  assert.match(url, /query=%22Murray%22%20OR%20%22Kentucky%22/);
  assert.match(url, /timespan=3d/);
  assert.match(url, /maxrecords=25/);
});
