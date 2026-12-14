// Paste into a new Scriptable script named My Weather.
// The app fills in this endpoint with your city and daily times.
const endpoint = "https://weather.bevsoft.com/api/briefing?format=widget&lat=-33.8688&lon=151.2093&place=Sydney&leave=08%3A00&lunch=12%3A00&home=17%3A30";
const family = config.widgetFamily || 'medium';
const lock = family.startsWith('accessory');
const widget = new ListWidget();
widget.url = endpoint.split('/api/')[0] + '/';
widget.refreshAfterDate = new Date(Date.now() + 30 * 60000);
if (!lock) {
	widget.setPadding(12, 14, 12, 14);
	widget.backgroundColor = Color.dynamic(new Color('#faf8ef'), new Color('#10211d'));
}

function line(parent, value, size, bold = false) {
	const label = parent.addText(value);
	label.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
	label.lineLimit = 1;
	label.minimumScaleFactor = 0.72;
	if (!lock) label.textColor = Color.dynamic(new Color('#1d4037'), new Color('#eff6ef'));
	return label;
}

function forecast(day) {
	const headline = day.plan?.headline || day.conditions;
	const pack = day.plan?.pack.join(' · ');
	const uv = 'UV ' + day.uv.peak;
	const home = 'Home ' + day.home.feels + '° · ' + day.home.rain + '% rain';
	const title = day.dayLabel + ' · ' + day.place;
	if (family === 'accessoryInline') {
		line(widget, day.dayLabel + ' · ' + headline + ' · ' + uv, 12);
	} else if (family === 'accessoryCircular') {
		line(widget, day.dayLabel, 10).centerAlignText();
		line(widget, uv, 15, true).centerAlignText();
	} else if (family === 'accessoryRectangular') {
		line(widget, title, 12, true);
		line(widget, headline, 13, true);
		line(widget, home + ' · ' + uv, 12);
	} else if (family === 'small') {
		line(widget, title, 12, true);
		widget.addSpacer();
		line(widget, headline, 15, true).lineLimit = 2;
		line(widget, home, 12);
		line(widget, uv + ' · ' + day.uv.category, 12);
		if (pack) line(widget, pack, 11);
	} else {
		const top = widget.addStack();
		line(top, title, 13, true);
		top.addSpacer();
		const now = new Date();
		line(top, 'Updated ' + now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0'), 10);
		widget.addSpacer();
		line(widget, headline, 17, true);
		widget.addSpacer();
		const row = widget.addStack();
		for (const [name, point] of [['Leave', day.leave], ['Lunch', day.lunch], ['Home', day.home]]) {
			if (name !== 'Leave') row.addSpacer();
			const column = row.addStack();
			column.layoutVertically();
			line(column, name + ' ' + point.label, 11);
			line(column, point.feels + '°', 19, true);
			line(column, name === 'Lunch' ? 'UV ' + point.uv : point.rain + '% rain', 12);
		}
		widget.addSpacer();
		line(widget, pack ? 'Pack ' + pack + ' · Peak ' + uv : uv + ' · ' + day.uv.category, 12, true);
	}
}

try {
	const request = new Request(endpoint);
	request.timeoutInterval = 10;
	const day = await request.loadJSON();
	if (!day.leave || !day.lunch || !day.home || !day.uv) throw new Error('Incomplete forecast');
	forecast(day);
} catch {
	line(widget, lock ? 'No forecast' : 'Weather unavailable', 13, true);
	if (!lock) line(widget, 'Tap to open Weather', 12);
	widget.refreshAfterDate = new Date(Date.now() + 10 * 60000);
}

Script.setWidget(widget);
if (config.runsInApp) await widget.presentMedium();
Script.complete();
