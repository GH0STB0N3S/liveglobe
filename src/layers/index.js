// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=13';
import {planes} from './planes.js?v=13';
import {alerts} from './alerts.js?v=13';
import {iss} from './iss.js?v=13';
import {outages} from './outages.js?v=13';

export const layers = [quakes, planes, alerts, iss, outages];
