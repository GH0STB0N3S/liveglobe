// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=44';
import {planes} from './planes.js?v=44';
import {alerts} from './alerts.js?v=44';
import {iss} from './iss.js?v=44';
import {outages} from './outages.js?v=44';

export const layers = [quakes, planes, alerts, iss, outages];
