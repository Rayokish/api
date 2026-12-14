const dns = require('dns').promises;

async function dnsCheck(domain) {
    try {
        if (!domain) throw new Error("Domain is required");

        const [aRecords, aaaaRecords, mxRecords, txtRecords, nsRecords] = await Promise.allSettled([
            dns.resolve4(domain),
            dns.resolve6(domain),
            dns.resolveMx(domain),
            dns.resolveTxt(domain),
            dns.resolveNs(domain)
        ]);

        return {
            domain,
            A: aRecords.status === 'fulfilled' ? aRecords.value : [],
            AAAA: aaaaRecords.status === 'fulfilled' ? aaaaRecords.value : [],
            MX: mxRecords.status === 'fulfilled' ? mxRecords.value : [],
            TXT: txtRecords.status === 'fulfilled' ? txtRecords.value.map(r => r.join('')) : [],
            NS: nsRecords.status === 'fulfilled' ? nsRecords.value : []
        };
    } catch (error) {
        throw new Error(`DNS Error: ${error.message}`);
    }
}

module.exports = { dnsCheck };
