// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=41';
import {planes} from './planes.js?v=41';
import {alerts} from './alerts.js?v=41';
import {iss} from './iss.js?v=41';
import {outages} from './outages.js?v=41';

export const layers = [quakes, planes, alerts, iss, outages];
