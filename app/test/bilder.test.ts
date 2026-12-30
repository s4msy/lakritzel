import { expect, test } from 'vitest';
import { bilderIn } from '../src/lib/api.ts';

test('Bilder einer Notiz, neben ihr oder ab der obersten Ebene', () => {
	expect(bilderIn('Büro/n.md', '![](../images/a.png) ![x](<images/b c.jpg>) ![](https://x.de/images/c.png) ![](../../images/d.png) ![](/images/e.png)')).toEqual([
		'images/a.png', 'images/b c.jpg', 'images/d.png'
	]);
});
