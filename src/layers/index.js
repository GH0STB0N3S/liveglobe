// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=27';
import {planes} from './planes.js?v=27';
import {alerts} from './alerts.js?v=27';
import {iss} from './iss.js?v=27';
import {outages} from './outages.js?v=27';

export const layers = [quakes, planes, alerts, iss, outages];
