## aim
to build a very simple but accurate agent which does the following:
user asks a question, use both ur db aswa scrape latest information from internet and answer the query adequately

- always make sure the websites used for scraping are 100% authorized, authentic, official sources
- always cite the source in the final answer
- everything is made exclusively to cater to indian users, only focus on indian content

## app description:
Vehicle Safety Intelligence Assistant (autonomous and driver-assist crashes, recalls, complaints)
Problem: regulators publish a lot of public data about their crashes, complaints, recalls and investigations. Journalists, insurers, safety researchers and lawyers all need answers from it, but the data is scattered across sources, messy, and full of free-text narratives. Your system is an AI analyst that answers questions from this data, with evidence.
Real data you'd use (verify current access and formats yourself)

## notes:
no four groups are just instances of what kind of users do we have, there is no difference in the workflow, our main users are two - a consumer: insurance policies, basic rules, accident statistics, etc; producer: government regulations, accident statistics
- aswa means as well as
- cite means the original source, even a db record needs to have the original source it was taken from and that shud be given 
- when i say authorized or authentic source i mean - for a regulation the official government website is the source, for a crime report the official government body responsible's website or docuuments published, etc
- when i say exclusively to indian users i meant, just make all ur sources only indian because all the users are gonna be strictly indian, manufacturers which function in india should be taken into account, accident location is obviousl indian
- u r gonna use both db and internet, design a startegy for the best user experience
- very simple just means - dont over optimize and create a complex agent, just keep it simple as much as possible and dont comprimise accuracy

- requirements.md is the product_req.md

- answer other quuestions ur self, assume the most approrpirate for this use case

## the app we are currently building should just be able to give a quick demo, so dont spend a lot of time on performance, scalability, latency, use simple auth, infra just for it to run for the demo, keep the core function of accuracy and agent behaviour intact, it should be very robust, but evyth around it like accounts, auth, infra, etc etc dont have to be taken seriously, absolutely forget about observability.

## resources
i only hv a gemini api key as of now (but make the agent model agnostic) and other basic tools reqired for a tiny project
i do not wanna use bulky production tools like aws apis, etc
i dont wanna use complex tools like scrapers, etc
find simple tools and components required which wont comprimise the accuracy and robust working of the agent but are very easy to setup and integrate and are appropriate
